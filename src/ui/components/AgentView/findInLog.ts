/** The bodies of the prompts and the answers, which the find reads. */
export const FIND_TEXT = { 'data-agent-find-text': '' };

/** Each place of the query in the prompts and answers, in reading order; case and line breaks do not count. */
export const findRanges = (log: Element, query: string): Range[] => {
  const words = query.trim().split(/\s+/);
  if (!words[0]) return [];
  const pattern = new RegExp(
    words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+'),
    'gi'
  );
  return [...log.querySelectorAll('[data-agent-find-text]')].flatMap((body) => {
    // A match can start in one node and end in another, such as around a bold word.
    const nodes: { node: Node; start: number }[] = [];
    let text = '';
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: text.length });
      text += walker.currentNode.nodeValue ?? '';
    }
    let at = 0;
    return [...text.matchAll(pattern)].map((match) => {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const range = document.createRange();
      while (nodes[at + 1]?.start <= start) at += 1;
      range.setStart(nodes[at].node, start - nodes[at].start);
      let last = at;
      while (nodes[last + 1]?.start < end) last += 1;
      range.setEnd(nodes[last].node, end - nodes[last].start);
      return range;
    });
  });
};

/** Unfolds the rows around a match, then scrolls the log, and a wide block in it, to the match. */
export const revealRange = (range: Range, log: Element): void => {
  const ancestors: Element[] = [];
  for (
    let element = range.startContainer.parentElement;
    element && log.contains(element);
    element = element.parentElement
  ) {
    ancestors.push(element);
    if (element instanceof HTMLDetailsElement) element.open = true;
  }
  for (const element of ancestors) {
    const match = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    if (element.scrollHeight > element.clientHeight) {
      element.scrollTop +=
        match.top - box.top - (element.clientHeight - match.height) / 2;
    }
    if (match.left < box.left || match.right > box.right) {
      element.scrollLeft +=
        match.left - box.left - (element.clientWidth - match.width) / 2;
    }
  }
};

/**
 * Tells if Cmd/Ctrl+F is for the open conversation: always in the full view and in the agent
 * window, and in the side panel while the focus is in it. Else it is for the workspace.
 */
export const isFindForAgent = (): boolean => {
  const log = document.querySelector('[data-agent-find]');
  if (!log) return false;
  const panel = log.closest('[data-agent-panel]');
  return (
    !panel ||
    panel.getAttribute('data-agent-panel') === 'full' ||
    panel.contains(document.activeElement)
  );
};
