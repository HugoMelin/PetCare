import { createAuthClient } from "better-auth/vue";
import { usePetStore } from "~/stores/petStore";
import { toast } from "vue-sonner";
import { disableDevicePush } from "~/lib/push-client";
import { adminClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  plugins: [adminClient()],
});

export async function signUp(email, password, name) {
  const petStore = usePetStore();
  petStore.clearPetCache();

  const { data, error } = await authClient.signUp.email(
    {
      email,
      password,
      name,
      callbackURL: "/",
    },
    {
      onSuccess: (ctx) => {
        console.log("Sign-up successful:", ctx);
        return navigateTo("/");
      },
      onError: (ctx) => {
        console.error("Sign-up error:", ctx.error);
      },
    },
  );

  return { data, error };
}

export async function signIn(email, password, rememberMe = false) {
  const petStore = usePetStore();
  petStore.clearPetCache();

  const { data, error } = await authClient.signIn.email(
    {
      email,
      password,
      rememberMe,
      callbackURL: "/",
    },
    {
      onSuccess: (ctx) => {
        console.log("Sign-in successful:", ctx);
        return navigateTo("/");
      },
      onError: (ctx) => {
        console.error("Sign-in error:", ctx.error);
      },
    },
  );

  return { data, error };
}

export async function signOut() {
  try {
    await disableDevicePush();
  } catch {
    toast.error(
      "Impossible de désactiver les notifications. Vérifiez votre connexion puis réessayez de vous déconnecter.",
    );
    return;
  }
  const petStore = usePetStore();
  petStore.clearPetCache();

  await authClient.signOut({
    fetchOptions: {
      onSuccess: () => {
        console.log("Sign-out successful");
        return navigateTo("/connexion");
      },
      onError: (ctx) => {
        console.error("Sign-out error:", ctx.error);
      },
    },
  });
}

export async function fetchUserSession() {
  return await authClient.getSession();
}

export async function sendPasswordResetEmail(email, redirectTo = null) {
  const { data, error } = await authClient.requestPasswordReset({
    email,
    redirectTo:
      redirectTo || `${window.location.origin}/reinitialiser-mot-de-passe`,
  });
  return { data, error };
}

export async function resetPassword(token, newPassword) {
  const { data, error } = await authClient.resetPassword({
    token,
    newPassword,
  });
  return { data, error };
}

export async function updateEmail(newEmail) {
  const { data, error } = await authClient.changeEmail({
    newEmail,
    callbackURL: `${window.location.origin}/parametres`,
  });
  return { data, error };
}

export async function updatePassword(oldPassword, newPassword) {
  const { data, error } = await authClient.changePassword({
    newPassword,
    currentPassword: oldPassword,
    revokeOtherSessions: true,
  });
  return { data, error };
}

export async function sendEmailVerification(email) {
  const { data, error } = await authClient.sendVerificationEmail({
    email,
    callbackURL: `${window.location.origin}/parametres`,
  });
  return { data, error };
}

export async function deleteAccount(password) {
  const { data, error } = await authClient.deleteUser({
    password,
  });
  return { data, error };
}
