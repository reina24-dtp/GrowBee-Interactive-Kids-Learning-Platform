import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
const firebaseConfig = {
  apiKey:            "AIzaSyDTSZby3Vn6WbANtYDjXcQEC7atigPKt2A",
  authDomain:        "growbee-web-dcf60.firebaseapp.com",
  projectId:         "growbee-web-dcf60",
  storageBucket:     "growbee-web-dcf60.firebasestorage.app",
  messagingSenderId: "5647339796",
  appId:             "1:5647339796:web:ecebb3f7274265365fb201"
};
const _app = initializeApp(firebaseConfig);
const _fdb  = getFirestore(_app);
window.__fdb     = _fdb;
window.__fdoc    = doc;
window.__fgetDoc = getDoc;
window.__fsetDoc = setDoc;
window.__fbReady = true;