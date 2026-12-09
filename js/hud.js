// HUD for the endless run: hearts, floor + quota, relic chips, boss bar, and the three-card offer.

import { RELIC_ART } from './assets.js';

const $ = (id) => document.getElementById(id);
const HEART = '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C3.5 14.6 1 10.4 1 6.8 1 3.6 3.5 1 6.5 1 9 1 11 2.6 12 4.6 13 2.6 15 1 17.5 1 20.5 1 23 3.6 23 6.8c0 3.6-2.5 7.8-11 14.2z"/></svg>';
const GLYPH = { edge: '✎', reach: '↔', feather: '✧', paper: '▭', quill: '⌁', tumble: '↻', blood: '❥', burst: '✷', scrap: '∈', spring: '❀' };

/** Relic icon markup: generated art when it exists, otherwise a drawn glyph. */
function icon(id, size) {
  const src = RELIC_ART[id];
  if (src) return `<img src="${src}" width="${size}" height="${size}" alt="">`;
  return `<span class="glyph" style="font-size:${Math.round(size * 0.78)}px">${GLYPH[id] || '✦'}</span>`;
}

export class Hud {
  constructor(player) {
    this.player = player;
    this.el = {
      hud: $('hud'), hearts: $('hearts'), floor: $('floor'), quotaText: $('quotaText'), quotaFill: $('quotaFill'),
      biome: $('biome'), coords: $('coords'), relics: $('relics'), boss: $('boss'), bossFill: $('bossFill'), bossName: $('bossName'),
      title: $('title'), help: $('help'), toast: $('toast'), prompt: $('prompt'),
      card: $('card'), cardTitle: $('cardTitle'), cardSub: $('cardSub'), picks: $('picks'), cardText: $('cardText'), cardHint: $('cardHint'),
      damage: $('damage'), floaters: $('floaters'),
    };
    this._hp = -1;
    this._max = -1;
    this._quota = '';
    this._toastT = 0;
    this.onPick = null;
    this.setHearts(player.hp, player.maxHp);
  }

  setHearts(hp, max) {
    if (hp === this._hp && max === this._max) return;
    this._hp = hp;
    this._max = max;
    let h = '';
    for (let i = 0; i < max; i++) h += `<i class="${i < hp ? 'on' : 'off'}">${HEART}</i>`;
    this.el.hearts.innerHTML = h;
  }

  setFloor(n, kills, quota) {
    this.el.floor.textContent = `第 ${n} 层`;
    const key = `${kills}/${quota}`;
    if (key !== this._quota) {
      this._quota = key;
      this.el.quotaText.textContent = `墨怪 ${kills} / ${quota}`;
      this.el.quotaFill.style.width = `${Math.min(1, kills / quota) * 100}%`;
    }
  }

  setWhere(biome, x, z) {
    this.el.biome.textContent = biome;
    this.el.coords.textContent = `${Math.round(x)} · ${Math.round(z)}`;
  }

  setRelics(list) {
    this.el.relics.innerHTML = list
      .map((r, i) => `<div class="chip" title="${r.name}：${r.desc}" style="transform:rotate(${(i % 2 ? 1 : -1) * 1.2}deg)">${icon(r.id, 26)}<span>${r.name}</span></div>`)
      .join('');
  }

  setBoss(m) {
    if (!m) { this.el.boss.classList.remove('on'); return; }
    this.el.boss.classList.add('on');
    this.el.bossFill.style.transform = `scaleX(${Math.max(0, m.hp / m.maxHp)})`;
  }

  toast(text, dur = 2.6) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('on');
    this._toastT = dur;
  }

  setPrompt(text) {
    this.el.prompt.innerHTML = text || '';
    this.el.prompt.classList.toggle('on', !!text);
  }

  floater(sx, sy, text, cls) {
    const d = document.createElement('span');
    d.className = 'floater ' + (cls || '');
    d.textContent = text;
    d.style.left = sx + 'px';
    d.style.top = sy + 'px';
    this.el.floaters.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  flashDamage() {
    const d = this.el.damage;
    d.classList.remove('on');
    void d.offsetWidth;
    d.classList.add('on');
  }

  showTitle(on) { this.el.title.classList.toggle('on', on); }
  showHelp(on) { this.el.help.classList.toggle('on', on); }
  showHud(on) { this.el.hud.classList.toggle('on', on); }

  /** The three-card offer. `list` is an array of relic definitions. */
  showPicks(list, floor) {
    this.el.picks.innerHTML = '';
    list.forEach((r, i) => {
      const b = document.createElement('button');
      b.className = 'pick';
      b.type = 'button';
      b.innerHTML = `<div class="ico">${icon(r.id, 54)}</div>
        <b>${r.name}</b><span>${r.desc}</span><div class="num">按 ${i + 1} 选择</div>`;
      b.addEventListener('click', () => this.onPick && this.onPick(r, i));
      this.el.picks.appendChild(b);
    });
    this.el.cardTitle.textContent = '翻开下一页';
    this.el.cardSub.textContent = `第 ${floor} 层已清空 · 挑一张带走`;
    this.el.cardText.hidden = true;
    this.el.cardHint.innerHTML = '<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 也可以';
    this.el.card.classList.add('on');
  }

  showCard(title, sub, text, hint) {
    this.el.cardTitle.textContent = title;
    this.el.cardSub.textContent = sub || '';
    this.el.cardText.hidden = false;
    this.el.cardText.innerHTML = text || '';
    this.el.cardHint.innerHTML = hint || '';
    this.el.picks.innerHTML = '';
    this.el.card.classList.add('on');
  }

  hideCard() { this.el.card.classList.remove('on'); }
  get cardOn() { return this.el.card.classList.contains('on'); }

  update(dt) {
    this.setHearts(this.player.hp, this.player.maxHp);
    if (this._toastT > 0) {
      this._toastT -= dt;
      if (this._toastT <= 0) this.el.toast.classList.remove('on');
    }
  }
}