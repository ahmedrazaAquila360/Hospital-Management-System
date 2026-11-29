"""Static server-rendered HTML checks. These do not replace browser/assistive-device acceptance."""
import json
import sys
from html.parser import HTMLParser

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'}
class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.parent = tag, dict(attrs or []), parent
        self.children, self.text = [], ''
    def content(self):
        if self.tag in {'script', 'style', 'template'} or self.attrs.get('aria-hidden') == 'true':
            return ''
        return self.text + ' '.join(child.content() for child in self.children)
class Document(HTMLParser):
    def __init__(self):
        super().__init__(); self.root = Node('document'); self.stack = [self.root]; self.nodes = []
    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs, self.stack[-1]); self.stack[-1].children.append(node); self.nodes.append(node)
        if tag not in VOID: self.stack.append(node)
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID: self.stack.pop()
    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]; break
    def handle_data(self, data): self.stack[-1].text += data

def inspect(html):
    doc = Document(); doc.feed(html); ids = {n.attrs['id']: n for n in doc.nodes if 'id' in n.attrs}
    labels = {n.attrs['for']: n.content().strip() for n in doc.nodes if n.tag == 'label' and 'for' in n.attrs}
    issues = []
    for node in doc.nodes:
        attrs = node.attrs
        if node.tag == 'html' and not attrs.get('lang'): issues.append('Document language missing')
        if node.tag == 'img' and 'alt' not in attrs: issues.append('Image alternate text attribute missing')
        if node.tag not in {'input', 'select', 'textarea', 'button'} or attrs.get('type') == 'hidden': continue
        if 'hidden' in attrs or attrs.get('aria-hidden') == 'true': continue
        name = attrs.get('aria-label', '').strip()
        if not name and attrs.get('aria-labelledby'):
            name = ' '.join(ids[item].content() for item in attrs['aria-labelledby'].split() if item in ids).strip()
        if not name: name = labels.get(attrs.get('id'), '')
        ancestor = node.parent
        while not name and ancestor:
            if ancestor.tag == 'label': name = ancestor.content().strip()
            ancestor = ancestor.parent
        if not name and node.tag == 'button': name = node.content().strip()
        if not name and attrs.get('type') in {'submit', 'button', 'reset'}: name = attrs.get('value', '').strip()
        if not name: issues.append(f'Unlabelled {node.tag}: {attrs.get("name") or attrs.get("id") or attrs.get("role") or "unnamed control"}')
    return sorted(set(issues))

cases = json.load(sys.stdin)
results = [{'route': case['route'], 'issues': inspect(case['html'])} for case in cases]
print(json.dumps(results, indent=2))
sys.exit(1 if any(item['issues'] for item in results) else 0)
