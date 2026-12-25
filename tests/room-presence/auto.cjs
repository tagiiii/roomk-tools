// 画面を自動で操作してゲームを進める部品（deep.cjs・swap.cjs・double.cjs で使う）
//   const { rnd, sceneOf, flat, viewOf, act } = require('./auto.cjs')(アプリのフォルダ名);
module.exports = (app) => {
  const EIGO = app === 'eigo-iro-narabe';
  let seed = Number(process.env.SEED || 7);
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  // いまの場面の名前（ルームの中身から）
  const sceneOf = (r) => {
    const g = r?.game ? (typeof r.game === 'string' ? JSON.parse(r.game) : r.game) : null;
    return [r?.status, r?.phase, r?.match?.phase, r?.match?.step, r?.round?.phase, r?.game?.phase, g?.phase, g?.step?.kind, EIGO ? r?.game?.screen : null, r?.turn?.phase, r?.gameState?.turn?.phase, r?.board?.turn?.phase, r?.game?.turn?.phase, typeof r?.state?.go === 'string' ? r.state.go : null].filter((x) => typeof x === 'string').filter((x, i, a) => a.indexOf(x) === i).join('/');
  };
  const SKIP = new Set(['hostConnected', 'hostDisconnectedAt', 'connections', 'disconnectedAt']);
  function flat(v, p = '', out = {}) {
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) if (!SKIP.has(k)) flat(v[k], p ? p + '/' + k : k, out); } else if (v !== undefined && v !== null) out[p] = v;
    return out;
  }
  // 本人の画面: 出ている画面の名前と、押せるもの・入力欄
  const viewOf = (c) => c.page.evaluate(() => {
    const vis = (n) => n.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true }) && n.getClientRects().length > 0;
    const text = (n) => { const m = n.cloneNode(true); m.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return m.textContent.replace(/\s+/g, ' ').trim().slice(0, 30); };
    const blocking = [...document.querySelectorAll('[data-roomk-blocking]')].filter(vis).map((n) => 'ふさぐ:' + (n.id || text(n)));
    const screens = [...document.querySelectorAll('.screen.active, .screen:not([hidden])')].filter(vis).map((n) => '画面:' + n.id);
    const items = [...document.querySelectorAll('button, input, textarea, select')].filter((n) => vis(n) && !n.disabled).map((n) => (n.tagName === 'BUTTON' ? '[' + text(n) + ']' : n.id || n.tagName) + (n.getAttribute('aria-pressed') === 'true' ? '*' : ''));
    return [...blocking, ...screens, ...items].sort();
  }).catch((e) => ['画面を読めない ' + e.message.slice(0, 80)]);

  const NEVER = 'コピー|QR|リンク|あそびかた|遊び方|使い方|help|feedback|フィードバック|ルームを(閉|と)じ|退出|トップ|ホーム|外す|全画面|音量|キャンセル|いいえ|待合室|さいしょから|最初から|やり直す|けす|消す|戻る|もどる|もどす|一覧|くわしい|このツール|ひとこと|進行だけ|かんたん表示';
  const SOFT = 'スキップ|パス|待たずに|変える|かえる|選び直|えらび直|終わ|おわ|やめる|もう一度|もういちど|締め切|しめき|閉じる|とじる';
  const Career = app === 'career-sugoroku' ? require('../career-sugoroku/e2e/lib.cjs') : null;
  // keep: ゲームを終わらせるボタンは押さない ／ aim: 押さずに、選んだボタンの文字と場所を返す（マウスで押したいとき）
  async function act(c, stuck, keep = false, aim = false) {
    if (Career) { const did = await Career.step(c, { hostProxyOnly: c.label === 'host' }).catch(() => ''); return did === 'wait' ? '' : did; }
    return c.page.evaluate(([never, soft, isStuck, r1, r2, windows, onlyAim]) => {
      // 「みんなにみせる画面をひらく」を押すたびに窓が増えると、端末が重くなって通信も詰まる（アプリの不具合に見えてしまう）。開くのは WINDOWS 枚まで
      if (!window.__open) { window.__open = window.open; window.__opened = 0; window.open = (...a) => ((window.__opened += 1) <= windows ? window.__open(...a) : null); }
      const vis = (n) => n.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true }) && n.getClientRects().length > 0;
      const text = (n) => { const m = n.cloneNode(true); m.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return (m.textContent + ' ' + (n.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim(); };
      // 出ている窓（モーダル）があれば、その中だけを操作する
      const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(vis);
      const root = dialogs[dialogs.length - 1] || document;
      for (const n of root.querySelectorAll('input, textarea')) {
        if (!vis(n) || n.disabled || n.readOnly || ['checkbox', 'radio', 'hidden', 'color', 'file'].includes(n.type)) continue;
        if (n.type === 'range') { n.value = Number(n.min || 0) + Math.floor(r1 * (Number(n.max || 100) - Number(n.min || 0))); } else if (n.value) continue;
        else n.value = n.type === 'number' || n.inputMode === 'numeric' ? String(Math.max(Number(n.min || 1), 3 + Math.floor(r1 * 20))) : ['ねこ', 'りんご', 'そら', 'でんしゃ', 'たいこ', 'かさ'][Math.floor(r1 * 6)];
        n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true }));
      }
      for (const n of root.querySelectorAll('canvas')) { // お絵かき: 線を1本ひく
        if (!vis(n)) continue;
        const b = n.getBoundingClientRect();
        const ev = (t, x, y) => n.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: b.x + b.width * x, clientY: b.y + b.height * y }));
        ev('pointerdown', r1 * 0.8 + 0.1, 0.3); ev('pointermove', r1 * 0.6 + 0.2, 0.5); ev('pointermove', r2 * 0.8 + 0.1, 0.6); ev('pointerup', r2 * 0.8 + 0.1, 0.6);
      }
      let list = [...root.querySelectorAll('button, [role=button], [onclick], select, input[type=radio], input[type=checkbox]')].filter((n) => vis(n) && !n.disabled && n.getAttribute('aria-disabled') !== 'true' && !n.closest('a, summary'))
        .filter((n) => { const t = text(n) + ' ' + n.id; return !new RegExp(never).test(t) && (isStuck || !new RegExp(soft).test(t)); });
      if (!list.length) return '';
      // 主ボタンを少し選ばれやすくする（選んでから決める画面で先へ進むように）
      const main = list.filter((n) => /primary/.test(n.className));
      const n = main.length && r2 < 0.45 ? main[Math.floor(r1 * main.length)] : list[Math.floor(r1 * list.length)];
      const t = text(n).slice(0, 30);
      if (onlyAim) {
        n.scrollIntoView({ block: 'center' });
        const b = n.getBoundingClientRect();
        return { text: t || n.id || n.tagName, x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      n.click();
      return t || n.id || n.tagName;
    }, [NEVER + (keep ? '|終わ|おわ|終了|やめ' + (process.env.KEEP_NEVER ? '|' + process.env.KEEP_NEVER : '') : ''), SOFT, stuck, rnd(), rnd(), Number(process.env.WINDOWS || 0), aim]).catch(() => '');
  }
  return { rnd, sceneOf, flat, viewOf, act };
};
