"""Encode a full OCR chapter together and decode its aligned OCR blocks."""
import json
import sys

import torch
from transformers import M2M100ForConditionalGeneration, M2M100Tokenizer
from transformers.modeling_outputs import BaseModelOutput


@torch.inference_mode()
def translate_chapter(model, tokenizer, blocks, keep, target):
    block_tokens = tokenizer(blocks, add_special_tokens=False)["input_ids"]
    tokens = []
    spans = []
    for block in block_tokens:
        start = len(tokens) + len(tokenizer.prefix_tokens)
        tokens.extend(block)
        spans.append((start, start + len(block)))
    input_ids = tokenizer.build_inputs_with_special_tokens(tokens)
    limit = model.config.max_position_embeddings
    if len(input_ids) > limit:
        raise ValueError(f"Chapter uses {len(input_ids)} tokens. M2M100 supports {limit}.")

    # Every block's state has attended to the full chapter. Restrict the
    # decoder's cross-attention to those contextualized states for its block.
    hidden = model.get_encoder()(input_ids=torch.tensor([input_ids])).last_hidden_state
    prefix = hidden[:, :len(tokenizer.prefix_tokens)]
    suffix = hidden[:, -len(tokenizer.suffix_tokens):]
    translations = blocks.copy()
    pending = [index for index, preserve in enumerate(keep) if not preserve]
    for start in range(0, len(pending), 8):
        indices = pending[start:start + 8]
        states = []
        for index in indices:
            first, last = spans[index]
            states.append(torch.cat((prefix, hidden[:, first:last], suffix), dim=1).squeeze(0))
        padded = torch.nn.utils.rnn.pad_sequence(states, batch_first=True)
        lengths = torch.tensor([state.shape[0] for state in states])
        mask = torch.arange(padded.shape[1]).unsqueeze(0) < lengths.unsqueeze(1)
        # Short OCR blocks need little output space. Limit runaway decoding
        # and keep at least one content token after the language tag.
        max_new_tokens = min(limit - 1, max(128, 4 * int(lengths.max())))
        output = model.generate(
            encoder_outputs=BaseModelOutput(last_hidden_state=padded),
            attention_mask=mask.to(torch.long),
            forced_bos_token_id=tokenizer.get_lang_id(target),
            num_beams=2,
            min_new_tokens=2,
            max_new_tokens=max_new_tokens,
            no_repeat_ngram_size=3,
            repetition_penalty=1.15,
            early_stopping=True,
            forced_eos_token_id=None,
        )
        for index, sequence in zip(indices, output, strict=True):
            if tokenizer.eos_token_id not in sequence[2:]:
                raise ValueError(f"M2M100 output reached its length limit for block b{index + 1}.")
            translations[index] = tokenizer.decode(sequence, skip_special_tokens=True)
    return translations


def main():
    torch.set_num_threads(4)
    model_name, source, target = sys.argv[1:]
    tokenizer = M2M100Tokenizer.from_pretrained(model_name, src_lang=source)
    model = M2M100ForConditionalGeneration.from_pretrained(model_name)
    chapter = json.load(sys.stdin)
    translations = translate_chapter(model, tokenizer, chapter["blocks"], chapter["keep"], target)
    print(json.dumps(translations, ensure_ascii=False))


if __name__ == "__main__":
    main()
