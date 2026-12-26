import { requireAuth } from "../../utils/auth";
import { updateReminder } from "../../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  return updateReminder(
    user.id,
    getRouterParam(event, "id")!,
    await readBody(event),
  );
});
