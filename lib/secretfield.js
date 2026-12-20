// Champs de jetons et de clés d'API (type « password ») : un bouton œil, dans le champ, affiche ou masque la valeur.
import { icon } from '../sidepanel/icons.js';

export function addRevealButtons(root = document) {
  for (const input of root.querySelectorAll('input[type=password]')) {
    if (input.parentElement.classList.contains('secret-field')) continue;
    const wrap = document.createElement('span');
    wrap.className = 'secret-field';
    input.before(wrap);
    wrap.append(input);
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'secret-eye' });
    const show = (visible) => {
      input.type = visible ? 'text' : 'password';
      btn.replaceChildren(icon(visible ? 'eye-off' : 'eye'));
      btn.title = visible ? 'Masquer' : 'Afficher';
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', String(visible));
    };
    show(false);
    // Clic dans un <label> : sans preventDefault, le focus et un second clic iraient au champ.
    btn.addEventListener('click', (e) => { e.preventDefault(); show(input.type === 'password'); });
    wrap.append(btn);
  }
}
