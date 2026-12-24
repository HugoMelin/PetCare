export interface CommunicationUser {
  id: string;
  name: string;
  email: string;
  emailEligible: boolean;
  pushEligible: boolean;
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
  status:
    | "draft"
    | "queued"
    | "scheduled"
    | "processing"
    | "completed"
    | "partial"
    | "failed";
  createdAt: string;
  results: {
    accepted: number;
    failed: number;
    skipped: number;
    pending: number;
    unknown: number;
  };
}
export interface CommunicationsResponse {
  users: CommunicationUser[];
  history: CommunicationRecord[];
}
