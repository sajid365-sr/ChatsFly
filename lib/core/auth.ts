import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/core/db";

export async function getAndSyncUser() {
  const { userId } = await auth();
  if (!userId) return null;

  const user = await currentUser();
  if (!user) return null;

  const primaryEmail =
    user.emailAddresses.find((address) => address.id === user.primaryEmailAddressId) ??
    user.emailAddresses[0];
  const email = primaryEmail?.emailAddress;
  if (!email) return null;

  const existingByUserId = await db.user.findUnique({ where: { userId } });
  let syncedUser: NonNullable<typeof existingByUserId>;

  if (existingByUserId) {
    syncedUser = existingByUserId;
  } else {
    const existingByEmail = await db.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });

    if (existingByEmail) {
      syncedUser = await db.user.update({
        where: { email: existingByEmail.email },
        data: { userId },
      });
    } else {
      syncedUser = await db.user.create({
        data: {
          userId,
          email,
          name: [user.firstName, user.lastName].filter(Boolean).join(" ") || "User",
          picture: user.imageUrl,
        },
      });
    }
  }

  // A verified email claims pending workspace invites without replacing or
  // changing any workspaces the member already owns.
  const verifiedEmails = user.emailAddresses
    .filter((address) => address.verification?.status === "verified")
    .map((address) => address.emailAddress.trim().toLowerCase());

  if (verifiedEmails.length > 0) {
    await db.workspaceMember.updateMany({
      where: {
        email: { in: verifiedEmails, mode: "insensitive" },
        status: "invited",
      },
      data: {
        userId,
        status: "active",
        joinedAt: new Date(),
      },
    });
  }

  return syncedUser;
}
