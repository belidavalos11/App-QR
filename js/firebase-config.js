import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  getAuth,
  GoogleAuthProvider
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDqAJGYzhHIMcka67TEUuEa1Qh5LyyVfdY",
  authDomain: "patodiyei-9db05.firebaseapp.com",
  projectId: "patodiyei-9db05",
  storageBucket: "patodiyei-9db05.firebasestorage.app",
  messagingSenderId: "55372101253",
  appId: "1:55372101253:web:84c3f59a07d52a9cbadbec",
  measurementId: "G-DEV73H8H9Z"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
