
import { Requisition, User, UserRole } from "../types";

const REQS_KEY = 'matflow_requisitions';
const USERS_KEY = 'matflow_users_db';

export interface DbUser extends User {
  password?: string;
}

export const mockDb = {
  // Requisitions
  getRequisitions: (): Requisition[] => {
    const data = localStorage.getItem(REQS_KEY);
    return data ? JSON.parse(data) : [];
  },
  
  saveRequisition: (req: Requisition) => {
    const reqs = mockDb.getRequisitions();
    const index = reqs.findIndex(r => r.id === req.id);
    if (index > -1) {
      reqs[index] = req;
    } else {
      reqs.unshift(req);
    }
    localStorage.setItem(REQS_KEY, JSON.stringify(reqs));
  },

  updateRequisitions: (reqs: Requisition[]) => {
    localStorage.setItem(REQS_KEY, JSON.stringify(reqs));
  },

  // Auth / Users
  createUser: (user: DbUser) => {
    const users = mockDb.getAllUsers();
    if (users.find(u => u.email.toLowerCase() === user.email.toLowerCase())) {
      throw new Error("Email already registered in the system.");
    }
    users.push({ ...user, isVerified: false });
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  },

  verifyUser: (email: string, code: string): boolean => {
    const users = mockDb.getAllUsers();
    const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (user && user.verificationCode === code) {
      user.isVerified = true;
      user.verificationCode = undefined;
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
      return true;
    }
    return false;
  },

  getUserByEmail: (email: string): DbUser | undefined => {
    const users = mockDb.getAllUsers();
    return users.find(u => u.email.toLowerCase() === email.toLowerCase());
  },

  updateUserPassword: (email: string, newPassword: string) => {
    const users = mockDb.getAllUsers();
    const index = users.findIndex(u => u.email.toLowerCase() === email.toLowerCase());
    if (index === -1) throw new Error("User not found");
    users[index].password = newPassword;
    users[index].verificationCode = undefined;
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  },

  setVerificationCode: (email: string, code: string) => {
    const users = mockDb.getAllUsers();
    const index = users.findIndex(u => u.email.toLowerCase() === email.toLowerCase());
    if (index === -1) return;
    users[index].verificationCode = code;
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  },

  getAllUsers: (): DbUser[] => {
    const data = localStorage.getItem(USERS_KEY);
    return data ? JSON.parse(data) : [];
  }
};
