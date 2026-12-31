import { requireAuth } from "../../../utils/auth";
import { requirePersonalRemindersEnabled } from "../../../utils/reminders/feature";
import { cancelReminder } from "../../../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  await requirePersonalRemindersEnabled();
  return cancelReminder(user.id, getRouterParam(event, "id")!);
});
