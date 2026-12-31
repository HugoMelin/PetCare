import { requireAuth } from "../../utils/auth";
import { requirePersonalRemindersEnabled } from "../../utils/reminders/feature";
import { updateReminder } from "../../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  await requirePersonalRemindersEnabled();
  return updateReminder(
    user.id,
    getRouterParam(event, "id")!,
    await readBody(event),
  );
});
