import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// Firebase Console > プロジェクトの設定 > マイアプリ > SDK の設定と構成 > 構成
// 以下の値を、自分のプロジェクトの firebaseConfig に置き換えてください。
const firebaseConfig = {
  apiKey: "AIzaSyAD73M-sRmNwrkfkk4FxfjYMOqFH0Sl-y4",
  authDomain: "oekaki-memory.firebaseapp.com",
  projectId: "oekaki-memory",
  storageBucket: "oekaki-memory.firebasestorage.app",
  messagingSenderId: "705015461842",
  appId: "1:705015461842:web:4fb2b2a3dbc911aed13a0b"
};
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
