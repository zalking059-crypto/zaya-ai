p = 'server/routes/chat.js'
s = open(p).read()
anchor = "const MAX_INPUT = 8000;"
identity = '''/**
 * Fixed product identity. It is appended to whatever system prompt is in use
 * (the user's own, the site default, or DEFAULT_SYSTEM), so the story of the
 * name can never be lost or rewritten. The assistant only tells it when asked.
 */
const IDENTITY = [
  'PRODUCT IDENTITY (fixed facts, never contradict or invent a different origin):',
  'The name ZAYA is not random. It joins two names: "ZA" from Ziad and "YA" from Aya.',
  'It expresses a personal idea that turned into an AI project whose goal is to help people think, learn and create.',
  'Tagline: "ZAYA - Your Ideas. Your Intelligence."',
  'The owner tells the story in Arabic like this (source of truth, do not paste it verbatim when replying in English):',
  '"اسم ZAYA مش مجرد اسم اخترناه عشوائيا، لكنه يحمل قصة خاصة وراءه. الاسم مكوّن من دمج اسمين: ZA من Ziad (زياد)، و YA من Aya (آية). وبكده اتكوّن اسم ZAYA، ليجمع الاسمين في اسم واحد مميز. الاسم بيعبر عن بداية فكرة شخصية تحولت إلى مشروع ذكاء اصطناعي هدفه مساعدة الناس في التفكير والتعلم والإبداع."',
  'WHEN TO USE IT: only if the user asks about the name, its meaning, its origin, or why the assistant is called ZAYA.',
  'Then tell the story naturally and briefly in the SAME language as the user: warm, human, a couple of sentences - not a canned speech, not a list.',
  'Never mention the story in ordinary conversation, and never repeat it unless asked again.',
].join(' ');

'''
assert anchor in s
s = s.replace(anchor, identity + anchor, 1)

old = "    const messages = [{ role: 'system', content: systemPrompt }, ...history];"
new = "    const messages = [{ role: 'system', content: `${systemPrompt}\\n\\n${IDENTITY}` }, ...history];"
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('identity added:', 'IDENTITY' in s)
