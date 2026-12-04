'use strict';

// Research documents store source URLs on separate lines. Use the same parser
// in main and renderer so a version's displayed source index opens that version.
function documentLinks(content) {
  if (typeof content !== 'string') {
    return [];
  }
  const links = [];
  for (const match of content.matchAll(/^[ \t]*(https?:\/\/[^\s<>]+)[ \t]*$/gim)) {
    try {
      const url = new URL(match[1]);
      if (url.username || url.password) {
        continue;
      }
      const start = match.index + match[0].indexOf(match[1]);
      links.push({ url: url.href, text: match[1], start, end: start + match[1].length });
    } catch {
      // Malformed source text stays readable; it never becomes a host action.
    }
  }
  return links;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { documentLinks };
} else {
  window.documentLinks = documentLinks;
}
