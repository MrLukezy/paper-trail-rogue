// Relics: the run-long modifiers offered after every cleared floor.

export const RELICS = [
  { id: 'edge', name: '锐墨', desc: '挥杖伤害 +1', apply: (m) => { m.dmg += 1; } },
  { id: 'reach', name: '长臂', desc: '攻击范围 +0.45', apply: (m) => { m.reach += 0.45; } },
  { id: 'feather', name: '轻羽', desc: '移动速度 +12%', apply: (m) => { m.speed *= 1.12; } },
  { id: 'paper', name: '厚纸', desc: '生命上限 +1，并回复 1 点', apply: (m) => { m.maxHp += 1; m.heal += 1; } },
  { id: 'quill', name: '疾书', desc: '挥杖速度 +16%', apply: (m) => { m.swing *= 0.86; } },
  { id: 'tumble', name: '翻滚', desc: '翻滚冷却 -40%', apply: (m) => { m.roll *= 0.6; } },
  { id: 'blood', name: '血墨', desc: '每击败 4 只墨怪回复 1 点生命', apply: (m) => { m.lifesteal += 1; } },
  { id: 'burst', name: '墨爆', desc: '击杀时墨迹炸开，伤及周围', apply: (m) => { m.boom += 1; } },
  { id: 'scrap', name: '拾荒', desc: '墨怪更容易掉落补给', apply: (m) => { m.drop += 0.12; } },
  { id: 'spring', name: '回春', desc: '每清空一层回复 1 点生命', apply: (m) => { m.regen += 1; } },
];

export function makeMods() {
  return { dmg: 0, reach: 0, speed: 1, maxHp: 5, swing: 1, roll: 1, lifesteal: 0, boom: 0, drop: 0.16, regen: 0, heal: 0 };
}

/** Three distinct relics that were not taken yet (or any three if the pool ran dry). */
export function offer(picked, count = 3) {
  const left = RELICS.filter((r) => !picked.includes(r.id));
  const pool = left.length >= count ? left : RELICS.slice();
  const out = [];
  while (out.length < count && pool.length) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}