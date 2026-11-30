/** @param {string} text */
function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** @param {string} text */
function unescapeHtml(text) {
  return text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

/** @param {string} input @param {string} section */
function wrapChapter(input, section) {
  return `<main id="${section}">\n${input}\n</main>`;
}

/** @param {string} output @param {string[]} ids */
function readTranslation(output, ids) {
  const document = /^<main id="번역">\s*([\s\S]*?)\s*<\/main>$/.exec(
    output.trim(),
  );
  if (!document)
    throw new Error('Expected a complete <main id="번역"> document.');
  const body = document[1];
  const entries = [...body.matchAll(/<p id="([^"]+)">([^<]*)<\/p>/g)];
  if (
    body.replace(/<p id="[^"]+">[^<]*<\/p>/g, "").trim() ||
    entries.length !== ids.length ||
    entries.some((entry, index) => entry[1] !== ids[index] || !entry[2].trim())
  ) {
    throw new Error(
      `Chapter alignment failed (expected ${ids.length} ordered IDs, got ${entries.length} paragraphs).`,
    );
  }
  return entries.map((entry) => unescapeHtml(entry[2].trim()));
}

module.exports = { escapeHtml, wrapChapter, readTranslation };
