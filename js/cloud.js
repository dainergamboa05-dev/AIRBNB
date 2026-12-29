import { getState, replaceState, subscribe } from './state.js';
import { createDefaultState, migrateState } from './storage.js';
import { mergeStates, canon } from './merge.js';

const config = {
  apiKey: 'AIzaSyCqdk1B0cV944Vn6qhL2u0RHeTD6Ty-zFk',
  authDomain: 'aibnb-8dee7.firebaseapp.com',
  projectId: 'aibnb-8dee7',
  storageBucket: 'aibnb-8dee7.firebasestorage.app',
  messagingSenderId: '767522747503',
  appId: '1:767522747503:web:7a2364a76922bc2297c99a'
};
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

const label = document.getElementById('sync-status');
const button = document.getElementById('btn-sync');
let fb, auth, db, ref, stop, timer;
let running = false;
let again = false;

function show(text) { label.textContent = text; }

function fail(err) {
  if (err?.code === 'permission-denied') show('Esta cuenta no tiene permiso. Revisa las reglas.');
  else show(`No se sincronizó (${err?.code || 'sin conexión'}). Tus datos siguen en este equipo.`);
}

function schedule() {
  if (!ref) return;
  clearTimeout(timer);
  timer = setTimeout(sync, 800);
}

async function sync() {
  if (!ref) return;
  if (running) { again = true; return; }
  running = true;
  show('Sincronizando…');
  try {
    const merged = await fb.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const remote = snap.exists() ? migrateState(JSON.parse(snap.data().json)) : null;
      const result = mergeStates(getState(), remote, createDefaultState());
      if (!remote || canon(result) !== canon(remote)) {
        tx.set(ref, { json: JSON.stringify(result), updatedAt: new Date().toISOString() });
      }
      return result;
    });
    // Puede que hayas capturado algo mientras se sincronizaba
    const final = mergeStates(getState(), merged, createDefaultState());
    if (canon(final) !== canon(getState())) replaceState(final);
    show('Sincronizado');
  } catch (err) {
    fail(err);
  }
  running = false;
  if (again) { again = false; schedule(); }
}

async function init() {
  if (fb) return;
  show('Conectando…');
  try {
    const [app, a, f] = await Promise.all(
      ['app', 'auth', 'firestore'].map((m) => import(`${SDK}/firebase-${m}.js`))
    );
    fb = { ...a, ...f };
    const instance = app.initializeApp(config);
    auth = fb.getAuth(instance);
    db = fb.getFirestore(instance);
    fb.onAuthStateChanged(auth, (user) => {
      stop?.();
      ref = user ? fb.doc(db, 'apps', 'vistaAlta') : null;
      button.textContent = user ? 'Salir' : 'Entrar con Google';
      button.classList.remove('hidden');
      show(user ? 'Sincronizando…' : 'Sin sincronizar');
      if (user) stop = fb.onSnapshot(ref, schedule, fail);
    });
  } catch {
    fb = undefined;
    show('Sin conexión con la nube. Puedes seguir capturando.');
  }
}

button.addEventListener('click', () => {
  if (auth.currentUser) fb.signOut(auth);
  else fb.signInWithPopup(auth, new fb.GoogleAuthProvider()).catch(fail);
});
subscribe(schedule);
window.addEventListener('online', () => { init(); schedule(); });
init();
