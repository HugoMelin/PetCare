import { requireAuth } from "../../utils/auth";
import { requirePersonalRemindersEnabled } from "../../utils/reminders/feature";
import { deleteReminder } from "../../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  await requirePersonalRemindersEnabled();
  await deleteReminder(user.id, getRouterParam(event, "id")!);
  setResponseStatus(event, 204);
  return null;
});
