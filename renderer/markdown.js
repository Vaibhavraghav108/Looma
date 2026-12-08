// Tiny, safe markdown renderer for streamed answers (escapes all HTML first).
(function () {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');

  function render(md) {
    const out = [];
    const lines = md.replace(/\r/g, '').split('\n');
    let inCode = false, code = [], list = null;
    const closeList = () => { if (list) { out.push(`<${list}>` + listItems.join('') + `</${list}>`); list = null; listItems = []; } };
    let listItems = [];
    for (const line of lines) {
      if (/^\s*```/.test(line)) {
        if (inCode) { out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); code = []; inCode = false; }
        else { closeList(); inCode = true; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      const ul = line.match(/^\s*[-*•]\s+(.*)/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
      if (ul || ol) {
        const type = ul ? 'ul' : 'ol';
        if (list && list !== type) closeList();
        list = type;
        listItems.push('<li>' + inline((ul || ol)[1]) + '</li>');
        continue;
      }
      closeList();
      const h = line.match(/^#{1,6}\s+(.*)/);
      if (h) { out.push('<p><strong>' + inline(h[1]) + '</strong></p>'); continue; }
      if (line.trim()) out.push('<p>' + inline(line) + '</p>');
    }
    if (inCode) out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
    closeList();
    return out.join('');
  }
  window.renderMarkdown = render;
})();
