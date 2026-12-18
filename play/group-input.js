import {groupLimit} from './control-groups.js';

export const holdMs = 550;

// The hold consumes the press. Lifting the finger must never also recall
// a group or activate a confirmation button underneath it.
export function bindGroupKeys(bar, {active, tap, hold, resetPair}) {
  let press;
  function cancel() {
    if (!press) return;
    clearTimeout(press.timer);
    press.button.classList.remove('holding');
    press = null;
  }

  function start(button, onTap, onHold, source, point) {
    cancel();
    if (!active()) return;
    button.classList.add('holding');
    const timer = setTimeout(() => {
      cancel();
      resetPair();
      if (button.isConnected && active()) onHold();
    }, holdMs);
    press = {button, onTap, source, point, timer};
  }

  function release(source) {
    if (source !== press?.source) return;
    const {button, onTap} = press;
    cancel();
    if (button.isConnected && active()) onTap();
  }

  function bindButton(button, onTap, onHold) {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      start(button, onTap, onHold, event.pointerId, {x:event.clientX, y:event.clientY});
    });
    button.addEventListener('pointermove', event => {
      if (press?.source !== event.pointerId) return;
      if (Math.hypot(event.clientX - press.point.x, event.clientY - press.point.y) > 12) cancel();
    });
    button.addEventListener('pointerup', event => release(event.pointerId));
    for (const type of ['pointercancel','lostpointercapture']) {
      button.addEventListener(type, event => {
        if (event.pointerId === press?.source) cancel();
      });
    }
    // Keyboard activation and accessibility tools can issue a standalone click.
    button.addEventListener('click', event => {
      if (event.detail === 0 && active()) onTap();
    });
    button.addEventListener('contextmenu', event => event.preventDefault());
  }

  bar.style.setProperty('--hold-ms', holdMs + 'ms');
  for (let i = 0; i < groupLimit; ++i) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'group-number';
    button.textContent = String(i + 1);
    bindButton(button, () => tap(i), () => hold(i));
    bar.append(button);
  }

  // Register before map controls consume pointerdown in the capture phase.
  window.addEventListener('pointerdown', event => {
    cancel();
    if (!bar.contains(event.target)) resetPair();
  }, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
    if (!active() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        !/^[1-9]$/.test(event.key) || Number(event.key) > groupLimit) return;
    event.preventDefault();
    const i = Number(event.key) - 1;
    if (!event.repeat) start(bar.children[i], () => tap(i), () => hold(i), event.code || event.key);
  });
  window.addEventListener('keyup', event => release(event.code || event.key));
  window.addEventListener('blur', cancel);
  return {cancel, bindButton};
}
