/* Firebase adapter for the existing portal application.
 * Uses Firebase Auth (email-link), Cloud Firestore and Cloud Storage.
 */
(function () {
  'use strict';
  var cfg = window.PORTAL_CONFIG || {};
  var required = ['apiKey', 'authDomain', 'projectId', 'appId'];
  var missing = required.filter(function (key) {
    return !cfg[key] || String(cfg[key]).indexOf('YOUR_') === 0;
  });
  if (missing.length) {
    console.error('Firebase config is incomplete. Missing:', missing.join(', '));
    window.portalApi = null;
    return;
  }

  if (!firebase.apps.length) firebase.initializeApp(cfg);
  var auth = firebase.auth();
  var authReady = new Promise(function (resolve) {
    var off = auth.onAuthStateChanged(function (user) { off(); resolve(user); });
  });
  var firestore = firebase.firestore();
  var storage = firebase.storage();

  /* Единая проверка корпоративного домена (клиент + правила) */
  function isCorporateEmail(email) {
    var domain = String(cfg.allowedEmailDomain || 'solotrade.ru').toLowerCase().trim();
    return !!email && String(email).trim().toLowerCase().endsWith('@' + domain);
  }
  function isAllowed(user) {
    return !!(user && user.email && isCorporateEmail(user.email));
  }
  function isVerifiedAllowed(user) {
    return isAllowed(user) && user.emailVerified === true;
  }
  function isAdmin(user) {
    var admins = (cfg.adminEmails || []).map(function (x) { return String(x).toLowerCase(); });
    return !!(user && user.email && admins.indexOf(user.email.toLowerCase()) >= 0);
  }

  /* Отправка письма со ссылкой для входа */
  window.portalSendSignInLink = async function (email) {
    var trimmed = String(email || '').trim().toLowerCase();
    if (!isCorporateEmail(trimmed)) {
      throw new Error('Вход разрешён только с адреса @' + (cfg.allowedEmailDomain || 'solotrade.ru'));
    }
    var actionCodeSettings = {
      url: window.location.origin + window.location.pathname + '?signIn=1',
      handleCodeInApp: true
    };
    await auth.sendSignInLinkToEmail(trimmed, actionCodeSettings);
    window.localStorage.setItem('portalEmailForSignIn', trimmed);
  };

  /* Завершение входа при возврате по ссылке */
  window.portalCompleteSignIn = async function () {
    if (!auth.isSignInWithEmailLink(window.location.href)) return null;
    var email = window.localStorage.getItem('portalEmailForSignIn');
    if (!email) email = window.prompt('Подтвердите ваш корпоративный email');
    if (!isCorporateEmail(email)) {
      throw new Error('Вход разрешён только с адреса @' + (cfg.allowedEmailDomain || 'solotrade.ru'));
    }
    var result = await auth.signInWithEmailLink(email, window.location.href);
    window.localStorage.removeItem('portalEmailForSignIn');
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    // Дожидаемся, пока currentUser обновится после signInWithEmailLink
    await new Promise(function (r) {
      if (auth.currentUser) return r();
      var off = auth.onAuthStateChanged(function () { off(); r(); });
    });
    return result.user;
  };

  function wrapDoc(path) {
    var ref = firestore.doc(path);
    return {
      get: function () { return ref.get(); },
      set: function (data, options) { return ref.set(data, options || {}); },
      delete: function () { return ref.delete(); }
    };
  }
  var DB = {
    doc: wrapDoc,
    collection: function (path) { return firestore.collection(path); }
  };

  var UserAPI = {
    me: async function () {
      await authReady;
      var user = auth.currentUser;
      if (!user) return null;
      if (!isVerifiedAllowed(user)) {
        await auth.signOut();
        throw new Error('Вход разрешён только с подтверждённого адреса @' + (cfg.allowedEmailDomain || 'solotrade.ru'));
      }
      var profile = {
        uid: user.uid,
        name: user.displayName || (user.email || '').split('@')[0] || 'Участник',
        email: user.email || '',
        avatarUrl: user.photoURL || '',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await firestore.collection('profiles').doc(user.uid).set(profile, { merge: true });
      return {
        id: user.uid,
        name: profile.name,
        email: profile.email,
        avatarUrl: profile.avatarUrl,
        isOwner: isAdmin(user),
        canEdit: isAdmin(user)
      };
    },
    can: async function (permission) {
      if (permission === 'data.write') return !!auth.currentUser && isVerifiedAllowed(auth.currentUser);
      return false;
    },
    profiles: async function (ids) {
      var result = {};
      await Promise.all(ids.map(async function (id) {
        var snap = await firestore.collection('profiles').doc(id).get();
        if (snap.exists) result[id] = snap.data();
      }));
      return result;
    }
  };

  var AssetsAPI = {
    upload: async function (file) {
      var user = auth.currentUser;
      if (!user) throw new Error('Сначала войдите в портал.');
      if (!isVerifiedAllowed(user)) {
        throw new Error('Вход разрешён только с подтверждённого адреса @' + (cfg.allowedEmailDomain || 'solotrade.ru'));
      }
      var safeName = String(file.name || 'image').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
      var path = 'submissions/' + user.uid + '/' + Date.now() + '_' + safeName;
      var ref = storage.ref(path);
      var snapshot = await ref.put(file, { contentType: file.type });
      return { id: await snapshot.ref.getDownloadURL(), path: path };
    }
  };

  window.portalSignOut = function () { return auth.signOut(); };
  window.portalApi = {
    use: async function (service) {
      if (service === 'user') return UserAPI;
      if (service === 'db') return DB;
      if (service === 'assets') return AssetsAPI;
      if (service === 'downloads') return {
        save: async function (file) {
          var blob = new Blob([file.data], { type: 'text/csv;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url; link.download = file.filename || 'download.csv';
          document.body.appendChild(link); link.click(); link.remove();
          URL.revokeObjectURL(url);
        }
      };
      throw new Error('Unknown portal service: ' + service);
    }
  };
  auth.onAuthStateChanged(function (user) {
    var overlay = document.getElementById('portal-login');
    if (overlay && !user) overlay.style.display = 'flex';
  });
})();