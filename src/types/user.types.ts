export const DIET_OPTIONS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;

export type Diet = (typeof DIET_OPTIONS)[number];

export interface UserProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
}

export interface User extends UserProfile {
  id: string;
  name?: string;
  email?: string;
  profileCompleted?: boolean;
  createdAt: string;
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  profile?: UserProfile;
}

export interface AuthTokenResponse {
  token: string;
  tokenType: 'Bearer';
  user: User;
}
