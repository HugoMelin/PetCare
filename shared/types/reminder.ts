export interface ReminderPet {
  photoUrl?: string | null;
  id: string;
  name: string;
  type: "dog" | "cat" | "other";
  breed?: string;
}

export interface ReminderPerson {
  id: string;
  name: string;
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
  isShared: boolean;
  canManage: boolean;
  creator: ReminderPerson;
  recipients?: ReminderPerson[];
}

export type ReminderInput = Omit<
  Reminder,
  "id" | "cancelled" | "isShared" | "canManage" | "creator" | "recipients"
> & { recipientIds?: string[] };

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
