/* eslint-disable no-undef */
self.__CWF_FCM_SW = true;
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
importScripts('/push-sw.js');

try {
  if (typeof firebase !== 'undefined' && Array.isArray(firebase.apps) && firebase.apps.length === 0) {
    firebase.initializeApp({
      apiKey: 'AIzaSyA9I4XwcQg9dkh3Cy7snRNx9jfByy0DRVQ',
      authDomain: 'gen-lang-client-0877564950.firebaseapp.com',
      projectId: 'gen-lang-client-0877564950',
      storageBucket: 'gen-lang-client-0877564950.firebasestorage.app',
      messagingSenderId: '1094875170368',
      appId: '1:1094875170368:web:11064e1a0b3d14466581a5',
    });
  }

  if (typeof firebase !== 'undefined' && typeof firebase.messaging === 'function') {
    const messaging = firebase.messaging();
    messaging.onBackgroundMessage(function (payload) {
      if (typeof dispatchUnifiedPushPayload === 'function') {
        return dispatchUnifiedPushPayload(payload);
      }
      if (typeof showGroupedNexusNotification === 'function') {
        return showGroupedNexusNotification(payload);
      }
      return Promise.resolve();
    });
  }
} catch {
  // Fallback cleanly to unified Web Push event handler inside push-sw.js
}
