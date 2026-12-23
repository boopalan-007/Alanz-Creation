
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js";

import {
    getAuth,
    GoogleAuthProvider
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    getFirestore
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import {
    getStorage
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-storage.js";

// FIREBASE CONFIG

const firebaseConfig = {
    apiKey: "AIzaSyAu4_-absOYqpQ82xHsOAei1asdnu7wQCc",
    authDomain: "alanz-creation.firebaseapp.com",
    projectId: "alanz-creation",
    storageBucket: "alanz-creation.firebasestorage.app",
    messagingSenderId: "252067780282",
    appId: "1:252067780282:web:a60d0a268d363d95641483",
    measurementId: "G-QGW6EQ0128"
};

// INITIALIZE FIREBASE

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

const provider = new GoogleAuthProvider();

provider.setCustomParameters({
    prompt: "select_account"
});

export { auth, db, storage, provider };
