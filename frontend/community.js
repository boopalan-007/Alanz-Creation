// =======================================
// ALANZ CREATION - COMMUNITY FEED
// =======================================

import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";

import {
    collection,
    addDoc,
    getDocs,
    serverTimestamp,
    query,
    orderBy
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

import { FALLBACK_PROFILE_IMAGE } from "./event-utils.js";
import { syncUserPreferences } from "./user-preferences.js";

let currentUser = null;
let currentProfileName = "Member";
let currentProfilePhoto = FALLBACK_PROFILE_IMAGE;

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;
    const prefs = await syncUserPreferences(user);
    currentProfileName =
        prefs?.name || user.displayName || user.email?.split("@")[0] || "Member";
    currentProfilePhoto =
        prefs?.photoURL || user.photoURL || FALLBACK_PROFILE_IMAGE;

    await loadPosts();
});

document.getElementById("backBtn")?.addEventListener("click", () => {
    window.location.href = "dashboard.html";
});

const postBtn = document.getElementById("postBtn");
const postText = document.getElementById("postText");

postBtn?.addEventListener("click", async () => {
    if (!currentUser) return;

    const text = (postText?.value || "").trim();
    if (!text) {
        alert("Please write something to post.");
        return;
    }

    postBtn.disabled = true;
    postBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Posting...';

    try {
        await addDoc(collection(db, "community"), {
            user: currentProfileName,
            userName: currentProfileName,
            createdByUid: currentUser.uid,
            photoURL: currentProfilePhoto,
            message: text,
            text: text,
            createdAt: serverTimestamp()
        });

        if (postText) postText.value = "";
        await loadPosts();
    } catch (error) {
        console.error("Post Failed:", error);
        alert("Unable to publish post: " + error.message);
    } finally {
        postBtn.disabled = false;
        postBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Post';
    }
});

async function loadPosts() {
    const feed = document.getElementById("communityFeed");
    if (!feed) return;

    feed.innerHTML = '<p class="feed-empty">Loading posts...</p>';

    try {
        const q = query(
            collection(db, "community"),
            orderBy("createdAt", "desc")
        );

        const snapshot = await getDocs(q);
        feed.innerHTML = "";

        if (snapshot.empty) {
            feed.innerHTML =
                '<p class="feed-empty">No community posts yet. Be the first to share!</p>';
            return;
        }

        snapshot.forEach((docSnap) => {
            const post = docSnap.data();

            const card = document.createElement("div");
            card.className = "post-card";

            const header = document.createElement("div");
            header.className = "post-header";

            const avatar = document.createElement("img");
            avatar.className = "post-avatar";
            avatar.src = post.photoURL || FALLBACK_PROFILE_IMAGE;
            avatar.alt = "Member avatar";
            avatar.onerror = () => {
                avatar.onerror = null;
                avatar.src = FALLBACK_PROFILE_IMAGE;
            };

            const author = document.createElement("h3");
            author.textContent =
                post.userName || post.user || "Community Member";

            header.append(avatar, author);

            const content = document.createElement("p");
            content.className = "post-content";
            content.textContent = post.message || post.text || "";

            const timeEl = document.createElement("small");
            if (post.createdAt && typeof post.createdAt.toDate === "function") {
                timeEl.textContent = post.createdAt.toDate().toLocaleString("en-IN");
            } else {
                timeEl.textContent = "Just now";
            }

            card.append(header, content, timeEl);
            feed.appendChild(card);
        });
    } catch (error) {
        console.error("Load Posts Error:", error);
        feed.innerHTML =
            '<p class="feed-empty">Unable to load community posts.</p>';
    }
}
