export interface ReminderPet {
  id: string;
  name: string;
  type: "dog" | "cat";
  breed?: string;
}

export interface Reminder {
  id: string;
  title: string;
  petId: string;
  scheduledAt: string;
  notes: string;
  noticeMinutes: number[];
  channels: ("push" | "email")[];
  cancelled: boolean;
}

export interface ReminderDemoResponse {
  reminders: Reminder[];
  pets: ReminderPet[];
  referenceTime: string;
}
