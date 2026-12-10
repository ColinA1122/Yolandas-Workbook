// Firebase web settings for Yolanda's Workbook. These are public identifiers by design;
// who can read the books is decided by the Firestore rules (firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyAdFx1ZxNIiulhzD-ex2WpRlZ1dFOHv1ok',
  authDomain: 'yolanda-workbook.firebaseapp.com',
  projectId: 'yolanda-workbook',
  storageBucket: 'yolanda-workbook.firebasestorage.app',
  messagingSenderId: '169820831070',
  appId: '1:169820831070:web:4541c30936c0193a6e23cf',
};
// All of her books live under books/<BOOK>, so anyone allowed by the rules sees the same books.
export const BOOK = 'yolanda';
