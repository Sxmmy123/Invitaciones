import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Firebase web configuration is public. Access is enforced by Firestore rules.
export const app = initializeApp({
  apiKey: "AIzaSyCdWGjo6VXa4dWDry_eNJUc_e8kvcmhaeA",
  authDomain: "invitacion-data.firebaseapp.com",
  projectId: "invitacion-data",
  storageBucket: "invitacion-data.firebasestorage.app",
  messagingSenderId: "358327587638",
  appId: "1:358327587638:web:a28c9561b57be010c49997",
});
export const auth = getAuth(app);
auth.languageCode = "es";
export const authReady = setPersistence(auth, browserLocalPersistence);
export const db = getFirestore(app);
