import { requireAuth } from "../../../utils/auth";
import { cancelReminder } from "../../../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  return cancelReminder(user.id, getRouterParam(event, "id")!);
});
