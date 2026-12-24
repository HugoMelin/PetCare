export interface CommunicationUser {
  id: string;
  name: string;
  email: string;
}

export interface CommunicationDraft {
  title: string;
  body: string;
  audience: "all" | "custom";
  userIds: string[];
  channels: ("push" | "email")[];
  scheduledAt: string;
}

export interface CommunicationRecord extends CommunicationDraft {
  id: string;
  recipientCount: number;
  status: "draft" | "simulated" | "scheduled";
  createdAt: string;
}

export interface CommunicationsResponse {
  simulation: true;
  users: CommunicationUser[];
  history: CommunicationRecord[];
}
