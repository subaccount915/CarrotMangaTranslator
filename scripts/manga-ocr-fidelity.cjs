/** @typedef {import("../src/shared/reviewTable").ReviewRow} ReviewRow */
/** @typedef {(instruction: string, input: string) => Promise<string>} Request */
const { z } = require("zod");

/** @type {RegExp} */
const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const hangul = /\p{Script=Hangul}/u;
const punctuation = /^[\p{P}\p{S}\s]+$/u;
const auditSchema = z.object({ wrong: z.array(z.number().int().min(0)) });
const repairSchema = z.object({ fixed: z.record(z.string(), z.string()) });

const auditInstruction = [
  "당신은 일본 만화의 한국어 번역 검수자입니다. pairs의 각 항목은 id, jp(그 말풍선의 원문), ko(번역문)입니다.",
  "각 ko가 같은 항목의 jp에 근거하는지 확인하세요. 주위 항목은 문맥으로만 참고하세요.",
  "다른 대사나 지어낸 내용, 의미나 인물·숫자·부정의 변경, 중요 내용 누락을 찾아 해당 id만 반환하세요.",
  "표현 차이나 자연스러운 의역, 원문 자체가 단편인 경우는 오류가 아닙니다. OCR이 불명확하면 ko가 임의의 내용을 추가했는지 보세요.",
  '설명 없이 JSON 객체 하나만 반환하세요. 예: {"wrong":[2,5]}. 오류가 없으면 {"wrong":[]}.',
].join("\n");

const repairInstruction = [
  "일본어 만화 말풍선의 target 원문만 정확하고 자연스러운 한국어로 다시 번역하세요.",
  "이전·이후 원문은 문맥 참고용입니다. 내용, 화자, 부정, 이름이나 수치를 새로 만들거나 옮기지 마세요.",
  '각 id에 해당하는 한국어 번역을 JSON으로 반환하세요. 예: {"fixed":{"0":"번역문"}}. 모든 id를 포함하세요.',
].join("\n");

/**
 * @param {ReviewRow[]} rows
 * @param {ReadonlySet<ReviewRow>} unchanged
 * @param {Request} request
 */
async function verifyMangaDialogue(rows, unchanged, request) {
  /** @type {Array<{index: number, row: ReviewRow}>} */
  const candidates = [];
  for (const [index, row] of rows.entries()) {
    const source = row.source_text.trim();
    if (!source || unchanged.has(row)) continue;
    if (punctuation.test(source)) row.translated_text = source;
    else if (japanese.test(source)) candidates.push({ index, row });
  }
  let repaired = 0;
  let preserved = 0;
  for (let offset = 0; offset < candidates.length; offset += 36) {
    const group = candidates.slice(offset, offset + 36);
    const flagged = await audit(
      group.map(({ row }) => row),
      request,
    );
    const problems = group.filter(
      ({ row }, index) =>
        flagged.has(index) ||
        invalidKorean(row.translated_text, row.source_text),
    );
    for (let i = 0; i < problems.length; i += 8) {
      const subset = problems.slice(i, i + 8);
      const fixed = await repair(subset, rows, request);
      repaired += fixed;
      preserved += subset.length - fixed;
    }
  }
  console.log(
    `gemma: dialogue verification checked ${candidates.length} blocks, repaired ${repaired}, kept original ${preserved}`,
  );
}

/** @param {ReviewRow[]} rows @param {Request} request */
async function audit(rows, request) {
  const input = JSON.stringify({
    pairs: rows.map((row, id) => ({
      id,
      jp: row.source_text,
      ko: row.translated_text,
    })),
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const verdict = auditSchema.safeParse(
      readObject(await request(auditInstruction, input)),
    );
    if (verdict.success && verdict.data.wrong.every((id) => id < rows.length))
      return new Set(verdict.data.wrong);
  }
  throw new Error("Dialogue verification returned invalid block IDs.");
}

/** @param {Array<{index: number, row: ReviewRow}>} targets @param {ReviewRow[]} all @param {Request} request */
async function repair(targets, all, request) {
  const suggestions = await checkedRepairs(targets, all, request);
  let repaired = 0;
  for (const [index, target] of targets.entries()) {
    const replacement =
      suggestions[index] ??
      (targets.length > 1
        ? (await checkedRepairs([target], all, request))[0]
        : null);
    const { row } = target;
    if (replacement) {
      row.translated_text = replacement.translated_text;
      repaired++;
    } else {
      row.translated_text = row.source_text.trim();
      row.review_status = "needs_review";
      row.review_note =
        "자동 검수에서 원문과 일치하는 번역을 확인하지 못해 원문을 보존했습니다.";
    }
  }
  return repaired;
}

/** @param {Array<{index: number, row: ReviewRow}>} targets @param {ReviewRow[]} all @param {Request} request */
async function checkedRepairs(targets, all, request) {
  const input = JSON.stringify({
    targets: targets.map(({ index, row }, id) => ({
      id,
      before: nearbySource(all[index - 1], row.chapter_id),
      target: row.source_text,
      after: nearbySource(all[index + 1], row.chapter_id),
    })),
  });
  const response = repairSchema.safeParse(
    readObject(await request(repairInstruction, input)),
  );
  const replacements = targets.map(({ row }, id) => {
    const translated = response.success ? response.data.fixed[id] : undefined;
    return typeof translated === "string" &&
      !invalidKorean(translated, row.source_text)
      ? { ...row, translated_text: translated.trim() }
      : null;
  });
  const valid = replacements.flatMap((row) => (row ? [row] : []));
  const wrong = valid.length ? await audit(valid, request) : new Set();
  let checked = 0;
  return replacements.map((replacement) =>
    replacement && !wrong.has(checked++) ? replacement : null,
  );
}

/** @param {ReviewRow | undefined} row @param {string} chapter */
function nearbySource(row, chapter) {
  return row?.chapter_id === chapter ? row.source_text : "";
}

/** @param {string} translation @param {string} source */
function invalidKorean(translation, source) {
  const text = translation.trim();
  return (
    !text ||
    kana.test(text) ||
    (!hangul.test(text) && !punctuation.test(text)) ||
    text.length > Math.max(20, source.length * 4)
  );
}

/** @param {string} text */
function readObject(text) {
  try {
    const body = text
      .trim()
      .replace(/^```(?:json)?\s*([\s\S]+?)\s*```$/iu, "$1");
    return JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

module.exports = { verifyMangaDialogue };
