import { randomBytes } from "node:crypto";
import type { Response } from "express";

export function loginPage(res: Response, status = 200, error = "") {
  const nonce = randomBytes(18).toString("base64");
  res.set({
    "Content-Security-Policy":
      `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    "X-Content-Type-Options": "nosniff",
  });
  return res.status(status).type("html").send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg">
<title>Frame Studio | AI Creative Studio</title>
<style nonce="${nonce}">
  :root { --accent:#ffcbae; --paper:#faf5f1; --edge:#ffe1d22b; --display:Georgia,"Times New Roman",serif }
  * { box-sizing:border-box }
  body {
    margin:0; background:#17131f; color:var(--paper); color-scheme:dark;
    font:16px/1.45 "Segoe UI",system-ui,sans-serif;
  }
  .scene, .scene div, .scene::after { position:absolute; inset:0; pointer-events:none }
  .scene { position:fixed; overflow:hidden; isolation:isolate }
  .scene div {
    inset:-3%; background-size:cover; background-position:68% center;
    transform:translate3d(calc(var(--x,0) * var(--depth)),calc(var(--y,0) * var(--depth) * .6),0);
    transition:transform .65s cubic-bezier(.18,.65,.3,1);
  }
  .sky { background-image:url(/login/dawn.webp); --depth:-3px }
  .sky svg { position:absolute; top:30%; left:67%; width:42px; height:17px; stroke:#482b38; stroke-width:2.2 }
  .sky svg path { transform-origin:center; transform-box:fill-box }
  .sky::after {
    content:""; position:absolute; top:68%; left:72%; width:12%; height:10%;
    background:repeating-linear-gradient(transparent 0 5px,#fff5ce99 6px,transparent 8px);
    mask-image:radial-gradient(ellipse,#000,transparent 70%); opacity:0;
  }
  .ridge { background-image:url(/login/valley.webp); --depth:-10px }
  .pines { background-image:url(/login/pass.webp); --depth:-19px }
  .scene::after {
    content:""; background:linear-gradient(90deg,#120f20a8,transparent 60%),
      linear-gradient(0deg,#09081499,transparent 30%);
  }
  main {
    position:relative; min-height:100vh; min-height:100svh; display:grid; align-items:center;
    padding:40px clamp(48px,10vw,210px);
  }
  form {
    width:min(100%,432px); padding:clamp(32px,3vw,44px); border:1px solid var(--edge); border-radius:24px;
    background:linear-gradient(150deg,#2b2229f0,#121115f7 82%);
    backdrop-filter:blur(12px); box-shadow:0 28px 76px #0a06194d,inset 0 1px #ffdbc322;
  }
  .brand { display:flex; align-items:center; gap:18px; font-size:29px; font-weight:700; letter-spacing:-1.4px }
  .mark {
    width:33px; height:33px; margin:0 7px; transform-style:preserve-3d;
    transform:perspective(180px) rotateY(calc(-32deg + var(--x,0) * 12deg)) rotateX(calc(19deg - var(--y,0) * 12deg)) rotateZ(-13deg);
    transition:transform .65s ease-out;
  }
  .mark i {
    position:absolute; inset:0; border-radius:8px; background:#f5894721;
    box-shadow:1px 1px #924723,2px 2px #6e392c,0 0 18px #ff85441c;
    transition:transform .55s ease;
  }
  .mark i::after {
    content:""; position:absolute; inset:0; border-radius:inherit; padding:3px;
    background:linear-gradient(135deg,#ffe9cd,#ffb481 32%,#fff5e8 50%,#db7645 74%,#ffdda8);
    mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
    mask-composite:exclude;
  }
  .mark i:first-child { transform:translateZ(-15px) rotateZ(7deg) }
  .mark i:last-child { transform:translateZ(15px) rotateZ(-7deg) }
  form:focus-within .mark { transform:perspective(180px) rotateY(-22deg) rotateX(12deg) rotateZ(-9deg) }
  form:focus-within .mark i:first-child { transform:translateZ(-11px) }
  form:focus-within .mark i:last-child { transform:translateZ(11px) }
  h1 { margin:42px 0 10px; font:400 clamp(37px,3vw,44px)/1.06 var(--display); letter-spacing:-.045em }
  h1 em { font-style:italic; color:var(--accent) }
  p { margin:0 0 28px; color:#c9c2c5; font-size:14px }
  [role=alert] { padding:10px 12px; margin-bottom:18px; background:#422725; color:#ffd3bf; border-radius:10px }
  label { display:block; margin:18px 0 8px; font-size:14px; font-weight:550 }
  .field { position:relative; display:flex; align-items:center }
  svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round }
  .field > svg { position:absolute; left:16px; pointer-events:none; color:#c6b9b4 }
  .field:focus-within > svg { color:#ffbf97 }
  input,button { font:inherit; border:0; border-radius:12px }
  input {
    width:100%; min-width:0; height:50px; padding:0 14px 0 46px; background:#0e0d1366;
    border:1px solid #ffffff40; color:inherit; transition:border-color .18s,box-shadow .18s;
  }
  #password { padding-right:48px }
  input:is(:autofill, :-webkit-autofill) {
    -webkit-text-fill-color:var(--paper); caret-color:#ffceb1;
    box-shadow:inset 0 0 0 60px #282126;
  }
  input:is(:autofill, :-webkit-autofill):focus {
    border-color:#ffbe98;
    box-shadow:inset 0 0 0 60px #282126,0 0 0 3px #ffbb951f;
  }
  input:not(:focus):hover { border-color:#ffffff66 }
  input:focus { outline:none; border-color:#ffbe98; box-shadow:0 0 0 3px #ffbb951f }
  button { cursor:pointer; display:flex; align-items:center; justify-content:center }
  button:focus-visible { outline:2px solid #ffbe98; outline-offset:2px }
  .reveal { position:absolute; right:4px; width:44px; height:44px; background:transparent; color:#c9c2c5 }
  .reveal:hover { color:#ffd2b5 }
  [hidden],.reveal[aria-pressed=false] .slash { display:none }
  .enter {
    width:100%; height:50px; gap:10px; margin-top:28px; background:var(--accent); color:#231812;
    font-weight:650; box-shadow:inset 0 1px #ffffff70,0 5px 18px #ed945212;
  }
  .enter { transition:background .18s,transform .18s }
  .enter:hover { background:#ffdbbf }
  .enter:active { background:#ffbb95; transform:translateY(1px) }
  .enter svg { transition:transform .2s }
  .enter:hover svg { transform:translateX(3px) }
  @media(min-width:761px) and (max-width:980px) {
    main { padding-inline:5vw }
    form { width:360px; padding:30px }
    .scene div { background-position:66% center }
  }
  @media(max-width:760px) {
    main { justify-items:center; align-items:end; padding:clamp(90px,23svh,260px) 16px 24px }
    form { padding:26px 24px; border-radius:22px }
    h1 { margin-top:24px; font-size:clamp(31px,9vw,38px) }
    p { margin-bottom:22px }
    .sky svg { display:none }\n    .scene div { background-position:72% center; background-size:auto clamp(330px,55svh,540px); background-repeat:no-repeat; background-position-y:top }
    .scene::after { background:linear-gradient(transparent min(32svh,300px),#17131f min(51svh,505px)) }
  }
  @media(max-height:590px) {
    main { padding-block:20px }
    form { padding-block:22px }
    h1 { margin-top:16px }
    p { margin-bottom:14px }
  }
  @media(prefers-reduced-motion:reduce) { * {transition:none!important} }
  @media(prefers-reduced-motion:no-preference) {
    @keyframes settle { from { scale:1.045 } to { scale:1 } }
    @keyframes light { from { opacity:.65; transform:translateY(8px) } to { opacity:1; transform:none } }
    form { animation:light .42s ease-out }
    @keyframes glide { from { transform:translate(-6vw,2vh) } to { transform:translate(6vw,-2vh) } }
    @keyframes wings { 50% { transform:scaleY(-.55) } }
    @keyframes ripple { 50% { opacity:.8 } to { transform:translateY(10px) } }
    @media(min-width:761px) {
      .scene { animation:settle 3s ease-out }
      .sky svg { animation:glide 4.8s ease-out forwards }
      .sky svg path { animation:wings 1.6s ease-in-out 3 }
      .sky svg path + path { animation-duration:1.4s }
      .sky::after { animation:ripple 2.4s ease-in-out 2 }
    }
  }
  @media(prefers-reduced-motion:reduce) {
    *,*::after { transition:none!important }
    form:focus-within .mark i:first-child { transform:translateZ(-15px) rotateZ(7deg) }
    form:focus-within .mark i:last-child { transform:translateZ(15px) rotateZ(-7deg) }
    form:focus-within .mark,.mark { transform:perspective(180px) rotateY(-32deg) rotateX(19deg) rotateZ(-13deg) }
    .enter:hover svg { transform:none }
  }
</style>
</head>
<body>
<div class="scene" aria-hidden="true">
  <div class="sky">
    <svg viewBox="0 0 42 17"><path d="M2 3Q8 4 11 8Q14 4 20 3"/><path d="M27 11Q31 12 33 15Q36 12 40 11"/></svg>
  </div>
  <div class="ridge"></div>
  <div class="pines"></div>
</div>
<main>
  <form method="post" action="/login">
    <div class="brand"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>Frame</div>
    <h1>Enter the <em>studio.</em></h1>
    <p>Log in with your reviewer credentials.</p>
    ${error ? '<p role="alert">' + error + "</p>" : ""}
    <label for="username">Login ID</label>
    <div class="field">
      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 5 0 0 1 16 0v2"/></svg>
      <input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="128">
    </div>
    <label for="password">Password</label>
    <div class="field">
      <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
      <input id="password" type="password" name="password" autocomplete="current-password" required maxlength="256">
      <button hidden type="button" class="reveal" aria-label="Show password" aria-pressed="false" aria-controls="password">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg>
      </button>
    </div>
    <button class="enter" type="submit">Log in
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
    </button>
  </form>
</main>
<script nonce="${nonce}">
  const reveal = document.querySelector('.reveal');
  const password = document.querySelector('#password');
  reveal.hidden = false;
  reveal.addEventListener('click', () => {
    password.type = password.type === 'password' ? 'text' : 'password';
    reveal.setAttribute('aria-pressed', String(password.type === 'text'));
  });

  const motion = matchMedia('(prefers-reduced-motion:no-preference) and (pointer:fine) and (min-width:761px)');
  const root = document.documentElement;
  function tilt(x, y) {
    root.style.setProperty('--x', x);
    root.style.setProperty('--y', y);
  }
  document.addEventListener('pointermove', event => {
    if (motion.matches && event.pointerType === 'mouse')
      tilt(2 * event.clientX / innerWidth - 1, 2 * event.clientY / innerHeight - 1);
  });
  document.addEventListener('pointerleave', () => tilt(0, 0));
  motion.addEventListener('change', () => tilt(0, 0));
</script>
</body>
</html>`);
}
