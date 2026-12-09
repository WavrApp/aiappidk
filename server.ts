// One-file AI chat. Vercel environment variables:
//   OPENROUTER_API_KEY  (required)
//   APP_PASSWORD        (required, so strangers can't use your key)
//   MODEL               (optional, default "openrouter/free")
import { createServer } from 'node:http'

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>My AI</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#eef1fb,#171a2b);--fg:light-dark(#1b1f3a,#e8eaff);--box:light-dark(#fff,#242842);--me:#4b45d6}
*{box-sizing:border-box}
body{margin:0;height:100dvh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,sans-serif}
header,form,main{width:100%;max-width:720px;margin:0 auto;padding:12px 16px}
header{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:20px}
main{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
.m{white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 14px;border-radius:16px;background:var(--box);align-self:flex-start;max-width:90%}
.user{background:var(--me);color:#fff;align-self:flex-end}
form{display:flex;gap:8px}
textarea{flex:1;resize:none;font:inherit;padding:10px 14px;border-radius:14px;border:2px solid transparent;background:var(--box);color:inherit}
textarea:focus{outline:none;border-color:var(--me)}
button{font:inherit;border:0;border-radius:14px;padding:8px 16px;background:var(--me);color:#fff;cursor:pointer}
button:disabled{opacity:.5}
</style>
</head>
<body>
<header>My AI <button id="clear" type="button">New chat</button></header>
<main id="log"><div class="m">Ask me anything.</div></main>
<form id="f">
<textarea id="t" rows="2" placeholder="Type a message" aria-label="Message"></textarea>
<button id="send">Send</button>
</form>
<script>
const $ = id => document.getElementById(id)
let history = [], password = '', busy = false

function add(role, text) {
  const d = document.createElement('div')
  d.className = 'm ' + role
  d.textContent = text
  $('log').appendChild(d)
  $('log').scrollTop = $('log').scrollHeight
  return d
}

$('f').onsubmit = async e => {
  e.preventDefault()
  const text = $('t').value.trim()
  if (!text || busy) return
  if (!password) password = prompt('App password') || ''
  if (!password) return
  busy = true
  $('send').disabled = $('clear').disabled = true
  $('t').value = ''
  add('user', text)
  history.push({ role: 'user', content: text })
  const out = add('assistant', '...')
  let reply = ''
  try {
    const res = await fetch('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-password': encodeURIComponent(password) },
      body: JSON.stringify({ messages: history })
    })
    if (!res.ok) {
      if (res.status === 401) password = ''
      throw new Error(await res.text())
    }
    const reader = res.body.getReader(), decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data: ') || line.includes('[DONE]')) continue
        const data = JSON.parse(line.slice(6))
        if (data.error) throw new Error(data.error.message)
        reply += data.choices?.[0]?.delta?.content || ''
        if (reply) out.textContent = reply
        $('log').scrollTop = $('log').scrollHeight
      }
    }
    if (!reply) throw new Error('Empty reply. Try again.')
    history.push({ role: 'assistant', content: reply })
  } catch (err) {
    out.textContent = 'Error: ' + err.message
    history.pop()
    $('t').value = text
  }
  busy = false
  $('send').disabled = $('clear').disabled = false
}

$('t').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('f').requestSubmit() }
}
$('clear').onclick = () => { history = []; $('log').innerHTML = '' }
</script>
</body>
</html>`

createServer(async (req: any, res: any) => {
  const send = (code: number, text: string, type = 'text/plain') => {
    res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' })
    res.end(text)
  }
  try {
    if (req.method !== 'POST') return send(200, page, 'text/html')

    const { OPENROUTER_API_KEY, APP_PASSWORD, MODEL } = process.env
    if (!OPENROUTER_API_KEY || !APP_PASSWORD)
      return send(500, 'Set OPENROUTER_API_KEY and APP_PASSWORD in Vercel, then redeploy.')
    if (req.headers['x-password'] !== encodeURIComponent(APP_PASSWORD))
      return send(401, 'Wrong password. Send again to retry.')

    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 200000) return send(413, 'Chat is too long. Start a new chat.')
    }

    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + OPENROUTER_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL || 'openrouter/free',
        messages: JSON.parse(body).messages,
        stream: true
      })
    })
    if (!upstream.ok || !upstream.body)
      return send(502, 'OpenRouter error ' + upstream.status + ': ' + (await upstream.text()))

    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    for await (const chunk of upstream.body as any) res.write(chunk)
    res.end()
  } catch (err: any) {
    if (res.headersSent) res.end()
    else send(500, 'Server error: ' + err.message)
  }
}).listen(process.env.PORT ?? 3000)
