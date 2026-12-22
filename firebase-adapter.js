/* Firebase adapter for the existing portal application.
 * Email-link sign-in requires email confirmation when no local address is available.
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
    window.portalAuthReady = Promise.resolve(null);
    return;
  }

  if (!firebase.apps.length) firebase.initializeApp(cfg);
  var auth = firebase.auth();
  auth.languageCode = 'ru';
  var persistence = Promise.resolve();
  try {
    persistence = auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () {});
  } catch (e) {}
  var firestore = firebase.firestore();
  var storage = firebase.storage();
  var domain = String(cfg.allowedEmailDomain || 'solotrade.ru').toLowerCase().trim();

  function isCorporateEmail(email) {
    if (!domain) return !!email;
    return !!email && String(email).trim().toLowerCase().endsWith('@' + domain);
  }
  function isAllowed(user) {
    return !!(user && user.email && isCorporateEmail(user.email));
  }
  function isVerifiedAllowed(user) {
    return isAllowed(user) && user.emailVerified === true;
  }
  function adminList() {
    var list = ['olga.degtyareva@solotrade.ru'].concat(cfg.adminEmails || []);
    var seen = {};
    return list.map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(function (x) {
      if (!x || seen[x]) return false;
      seen[x] = true;
      return true;
    });
  }
  function isAdmin(user) {
    return !!(user && user.email && adminList().indexOf(String(user.email).toLowerCase()) >= 0);
  }
  function authError(e) {
    var code = e && e.code || '';
    if (code === 'auth/unauthorized-domain') return new Error('Этот домен не добавлен в Firebase Authentication → Authorized domains.');
    if (code === 'auth/operation-not-allowed') return new Error('В Firebase включите вход по email-ссылке: Authentication → Sign-in method → Email/Password → Email link.');
    if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') return new Error('Ссылка для входа устарела. Запросите новую.');
    if (code === 'auth/quota-exceeded') return new Error('Лимит писем исчерпан. Войдите с паролем или обратитесь к организатору.');
    if (code === 'auth/too-many-requests') return new Error('Слишком много попыток. Попробуйте позже.');
    if (code === 'auth/network-request-failed') return new Error('Проверьте подключение к интернету и повторите попытку.');
    if (['auth/invalid-credential','auth/wrong-password','auth/user-not-found','auth/invalid-login-credentials'].includes(code)) return new Error('Проверьте почту и пароль.');
    if (code === 'auth/invalid-email') return new Error('Введите адрес вида имя@' + domain + '.');
    return new Error((e && e.message) || 'Не удалось войти.');
  }
  function signInEmail() {
    var stored = '';
    try { stored = String(window.localStorage.getItem('portalEmailForSignIn') || '').trim().toLowerCase(); } catch (e) {}
    if (isCorporateEmail(stored)) return stored;
    return '';
  }
  function clearSignInUrl() {
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }
  async function rejectIfForeign(user) {
    if (user && !isAllowed(user)) {
      await auth.signOut();
      throw new Error('Вход разрешён только с адреса @' + domain);
    }
    return user;
  }

  window.portalSendSignInLink = async function (email) {
    var trimmed = String(email || '').trim().toLowerCase();
    if (!isCorporateEmail(trimmed) || trimmed.indexOf('@') !== trimmed.lastIndexOf('@')) {
      throw new Error('Введите адрес вида имя@' + domain + '.');
    }
    var continueUrl = window.location.origin + window.location.pathname + '?signIn=1';
    try { await auth.sendSignInLinkToEmail(trimmed, { url: continueUrl, handleCodeInApp: true }); }
    catch (e) { throw authError(e); }
    try { window.localStorage.setItem('portalEmailForSignIn', trimmed); } catch (e) {}
  };

  window.portalPasswordSetup = async function (email,password,reset) {
    var address = email.trim().toLowerCase();
    if (!isCorporateEmail(address)) throw new Error('Введите рабочую почту @' + domain);
    var settings = {url:window.location.origin + window.location.pathname};
    try {
      if (reset) {
        await auth.sendPasswordResetEmail(address,settings);
        return;
      }
      if (password.length<8) throw new Error('Используйте минимум 8 символов.');
      var result = await auth.createUserWithEmailAndPassword(address,password);
      try { await result.user.sendEmailVerification(settings); }
      finally { await auth.signOut(); }
    } catch (e) {
      if (e.code==='auth/user-not-found' && reset) return;
      if (e.code==='auth/email-already-in-use') throw new Error('Попробуйте войти или выберите «Задать или восстановить пароль».');
      if (e.code==='auth/weak-password') throw new Error('Выберите более сложный пароль.');
      throw authError(e);
    }
  };

  window.portalPasswordLogin = async function (email,password) {
    var address = email.trim().toLowerCase();
    if (!isCorporateEmail(address)) throw new Error('Введите рабочую почту @' + domain);
    try {
      var result = await auth.signInWithEmailAndPassword(address,password);
      if (!isVerifiedAllowed(result.user)) {
        try { await result.user.sendEmailVerification({url:window.location.origin+window.location.pathname}); }
        finally { await auth.signOut(); }
        throw new Error('Подтвердите адрес по ссылке в письме, затем войдите с паролем.');
      }
      clearSignInUrl();
      window.location.reload();
    } catch (e) { throw authError(e); }
  };

  window.portalCompleteSignIn = async function () {
    if (!auth.isSignInWithEmailLink(window.location.href)) return null;
    var email = signInEmail();
    if (!email) email = window.prompt('Подтвердите ваш адрес @' + domain);
    email = String(email || '').trim().toLowerCase();
    if (!isCorporateEmail(email)) {
      throw new Error('Вход разрешён только с адреса @' + domain);
    }
    var result = await auth.signInWithEmailLink(email, window.location.href);
    try { window.localStorage.removeItem('portalEmailForSignIn'); } catch (e) {}
    clearSignInUrl();
    await rejectIfForeign(result.user);
    return result.user;
  };

  window.portalAuthError = null;
  window.portalSigningIn = auth.isSignInWithEmailLink(window.location.href);
  var authReady = (async function () {
    await persistence;
    var restored = await new Promise(function (resolve) {
      var off = auth.onAuthStateChanged(function (user) { off(); resolve(user); });
    });
    if (isVerifiedAllowed(restored)) {
      if (window.portalSigningIn) clearSignInUrl();
      return restored;
    }
    if (window.portalSigningIn) {
      try { await window.portalCompleteSignIn(); }
      catch (e) {
        if (!auth.currentUser) window.portalAuthError = authError(e);
        else clearSignInUrl();
      }
    }
    return new Promise(function (resolve) {
      var off = auth.onAuthStateChanged(function (user) { off(); resolve(user || null); });
    });
  })();
  window.portalAuthReady = authReady;

  function wrapDoc(path) {
    var ref = firestore.doc(path);
    return {
      get: function () { return ref.get(); },
      set: function (data, options) { return ref.set(data, options || {}); },
      delete: function () { return ref.delete(); },
      onSnapshot: function (ok, err) { return ref.onSnapshot(ok, err); }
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
        throw new Error('Вход разрешён только с подтверждённого адреса @' + domain);
      }
      var profile = {
        uid: user.uid,
        name: user.displayName || (user.email || '').split('@')[0] || 'Участник',
        email: user.email || '',
        avatarUrl: user.photoURL || '',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      try {
        await firestore.collection('profiles').doc(user.uid).set(profile, { merge: true });
      } catch (e) {
        console.warn('Не удалось записать профиль', e);
      }
      var admin = isAdmin(user);
      return {
        id: user.uid,
        name: profile.name,
        email: profile.email,
        avatarUrl: profile.avatarUrl,
        isOwner: admin,
        canEdit: admin
      };
    },
    can: async function (permission) {
      if (permission === 'data.write') return !!auth.currentUser && isVerifiedAllowed(auth.currentUser);
      return false;
    },
    profiles: async function (ids) {
      var result = {};
      await Promise.all((ids || []).map(async function (id) {
        try {
          var snap = await firestore.collection('profiles').doc(id).get();
          if (snap.exists) result[id] = snap.data();
        } catch (e) {}
      }));
      return result;
    }
  };

  var AssetsAPI = {
    upload: async function (file) {
      var user = auth.currentUser;
      if (!user) throw new Error('Сначала войдите в портал.');
      if (!isVerifiedAllowed(user)) {
        throw new Error('Вход разрешён только с подтверждённого адреса @' + domain);
      }
      var safeName = String(file.name || 'image').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
      var path = 'submissions/' + user.uid + '/' + Date.now() + '_' + safeName;
      var ref = storage.ref(path);
      var snapshot = await ref.put(file, { contentType: file.type || 'image/jpeg' });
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
  authReady.then(function () {
    var wasSignedIn = !!auth.currentUser;
    auth.onAuthStateChanged(function (user) {
      if (wasSignedIn && !user && window.portalShowLogin) window.portalShowLogin();
      wasSignedIn = !!user;
    });
  });
})();
