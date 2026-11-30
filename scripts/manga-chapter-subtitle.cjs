/** @typedef {import("../src/shared/reviewTable").ReviewRow} ReviewRow */

/**
 * @param {(instruction: string, source: string) => Promise<string>} translate
 * @param {ReviewRow[]} rows
 */
async function translateJapaneseChapterSubtitle(translate, rows) {
  const [row] = rows;
  if (rows.length !== 1 || !row?.source_text.trim()) {
    throw new Error("Expected one nonempty OCR row for the chapter subtitle.");
  }
  const instruction =
    "당신은 일본 만화의 한국어 번역가입니다. 받은 일본어 소제목을 뜻에 맞는 짧은 한국어 제목으로 옮기세요. 원문이나 풀이 없이 한국어 제목 한 줄만 쓰세요. 예: 「再会。」 → 재회.";
  const source = `일본어 소제목: 「${row.source_text}」\n한국어 제목:`;
  const first = (await translate(instruction, source)).trim();
  row.translated_text = needsNewAttempt(first, row.source_text)
    ? (
        await translate(
          "일본 만화 소제목을 짧은 한국어 제목 하나로 옮기세요. 제목만 쓰세요. 괄호, 다른 후보, 풀이, 문장이나 화수 표기는 생략하세요. 예: 「再会。」 → 재회.",
          source,
        )
      ).trim()
    : first;
  return 1;
}

/** @param {string} output @param {string} source */
function needsNewAttempt(output, source) {
  return (
    !/[가-힣]/u.test(output) ||
    /[\r\n()<>`]|제\s*\d+\s*화|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
      output,
    ) ||
    output.length > Math.max(12, source.length * 4)
  );
}

module.exports = { translateJapaneseChapterSubtitle };
