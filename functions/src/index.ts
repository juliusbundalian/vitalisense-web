import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  getContext,
  inviteMember,
  setGrant,
  suspendMember,
} from "./access/members";
import type { Context } from "./access/policy";

import {
  createPatient,
  getPatient,
  listPatients,
  updatePatient,
} from "./patients/profiles";
import { appendHistory, listHistory } from "./patients/history";

const app = initializeApp();
const auth = getAuth(app);
const db = getFirestore(app);
function callable(handler: (ctx: Context, input: unknown) => Promise<unknown>) {
  return onCall({ region: "asia-east1" }, async (request) => {
    const requestTrace = randomUUID();
    const context: Context = {
      auth,
      db,
      requestTrace,
      uid: request.auth?.uid ?? "",
      attested: !!request.app,
      verify: async () => {
        const token = request.rawRequest.headers.authorization?.split(" ")[1];
        if (!token) throw Error("Missing token");
        const identity = await auth.verifyIdToken(token, true);
        return {
          uid: identity.uid,
          verified: identity.email_verified === true,
          secondFactor: !!identity.firebase.sign_in_second_factor,
        };
      },
    };
    try {
      return await handler(context, request.data);
    } catch (error) {
      if (error instanceof HttpsError)
        throw new HttpsError(error.code, error.message, {
          traceId: requestTrace,
        });
      throw new HttpsError("unavailable", "Service unavailable", {
        traceId: requestTrace,
      });
    }
  });
}
export const getContextV1 = callable(getContext);
export const inviteMemberV1 = callable(inviteMember);
export const suspendMemberV1 = callable(suspendMember);
export const setGrantV1 = callable(setGrant);

export const createPatientV1 = callable(createPatient);
export const getPatientV1 = callable(getPatient);
export const listPatientsV1 = callable(listPatients);
export const updatePatientV1 = callable(updatePatient);
export const appendHistoryV1 = callable(appendHistory);
export const listHistoryV1 = callable(listHistory);
