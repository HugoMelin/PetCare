import { requireAuth } from "../utils/auth";
import { createReminder } from "../utils/reminders/service";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  const result = await createReminder(user.id, await readBody(event));
  setResponseStatus(event, 201);
  return result;
});
