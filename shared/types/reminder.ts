export interface ReminderPet {
  photoUrl?: string | null;
  id: string;
  name: string;
  type: "dog" | "cat" | "other";
  breed?: string;
}

export interface Reminder {
  id: string;
  title: string;
  petId: string;
  scheduledAt: string;
  timeZone: string;
  notes: string;
  noticeMinutes: number[];
  channels: ("push" | "email")[];
  cancelled: boolean;
}

export type ReminderInput = Omit<Reminder, "id" | "cancelled">;

export type ReminderListTab = "upcoming" | "past" | "all";

export interface RemindersResponse {
  reminders: Reminder[];
  pets: ReminderPet[];
  referenceTime: string;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  stats: {
    upcoming: number;
    week: number;
    past: number;
  };
}
