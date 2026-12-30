import { initializeApp, type FirebaseOptions } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";
import {
  connectAuthEmulator,
  initializeAuth,
  inMemoryPersistence,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from "firebase/functions";

const region = "asia-east1";
const demo = {
  projectId: "demo-vitali-sense",
  apiKey: "demo-key",
  appId: "demo-vitali-sense-web",
};

export function createFirebaseClient(
  config: FirebaseOptions = demo,
  siteKey?: string,
) {
  const local = config.projectId === demo.projectId;
  if (
    !local &&
    (config.projectId !== "vitali-sense" ||
      !config.apiKey ||
      !config.authDomain ||
      !config.appId)
  )
    throw new Error("Missing Vitali-Sense development configuration");
  const app = initializeApp(config);
  if (!local && siteKey) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  const functions = getFunctions(app, region);
  if (local) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  }
  return {
    auth,
    signIn: (email: string, password: string) =>
      signInWithEmailAndPassword(auth, email, password),
    signOut: () => signOut(auth),
    async getContext() {
      if (!local && !siteKey)
        throw new Error(
          "Configure App Check before calling the development backend",
        );
      const response = await httpsCallable(
        functions,
        "getContextV1",
      )({ schemaVersion: 1 });
      return response.data;
    },
  };
}

export function configuredClient() {
  const env = import.meta.env;
  if (env.VITE_FIREBASE_TARGET !== "dev") return createFirebaseClient();
  return createFirebaseClient(
    {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    },
    env.VITE_FIREBASE_APP_CHECK_SITE_KEY,
  );
}
