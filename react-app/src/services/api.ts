const BASE_URL = 'http://localhost:8819/api';

class ApiService {
  private static getToken(): string | null {
    return localStorage.getItem('auth_token');
  }

  public static saveToken(token: string): void {
    localStorage.setItem('auth_token', token);
  }

  public static clearToken(): void {
    localStorage.removeItem('auth_token');
  }

  private static async headers(): Promise<HeadersInit> {
    const token = this.getToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  private static async handleResponse<T>(res: Response): Promise<T> {
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Invalid server response (${res.status})`);
    }

    if (res.ok) {
      return data as T;
    }

    const error = data && data.error ? data.error : `Request failed with status ${res.status}`;
    throw new Error(error);
  }

  public static async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'GET',
      headers: await this.headers(),
    });
    return this.handleResponse<T>(res);
  }

  public static async post<T>(path: string, body: any): Promise<T> {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: await this.headers(),
      body: JSON.stringify(body),
    });
    return this.handleResponse<T>(res);
  }

  public static async patch<T>(path: string, body: any): Promise<T> {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify(body),
    });
    return this.handleResponse<T>(res);
  }

  // Auth Endpoints
  public static register(email: string, username: string, password: string) {
    return this.post<{ user: any; token: string }>('/auth/register', { email, username, password });
  }

  public static login(email: string, password: string) {
    return this.post<{ user: any; token: string }>('/auth/login', { email, password });
  }

  // Users & Friends Endpoints
  public static getMe() {
    return this.get<any>('/users/me');
  }

  public static getFriends() {
    return this.get<any[]>('/users/friends');
  }

  public static getFriendRequests() {
    return this.get<any[]>('/users/friends/requests');
  }

  public static searchUsers(username: string) {
    return this.get<any[]>(`/users/search?username=${encodeURIComponent(username)}`);
  }

  public static sendFriendRequest(addresseeId: string) {
    return this.post<any>('/users/friends/request', { addresseeId });
  }

  public static respondFriendRequest(id: string, action: 'ACCEPTED' | 'REJECTED') {
    return this.patch<any>(`/users/friends/${id}/respond`, { action });
  }

  public static deposit(amount: number) {
    return this.post<any>('/users/deposit', { amount });
  }

  public static withdraw(amount: number) {
    return this.post<any>('/users/withdraw', { amount });
  }

  public static getTransactions() {
    return this.get<any[]>('/users/transactions');
  }

  // Matches Endpoints
  public static getMatches() {
    return this.get<any[]>('/matches');
  }

  public static getMatch(id: string) {
    return this.get<any>(`/matches/${id}`);
  }

  // Challenges Endpoints
  public static getChallenges() {
    return this.get<any[]>('/challenges');
  }

  public static createChallenge(receiverId: string, matchId: string, prediction: string, wagerAmount: number) {
    return this.post<any>('/challenges', { receiverId, matchId, prediction, wagerAmount });
  }

  public static respondChallenge(id: string, action: 'ACCEPTED' | 'DECLINED') {
    return this.patch<any>(`/challenges/${id}/respond`, { action });
  }

  // Admin Endpoints
  public static resolveChallenges() {
    return this.post<{ message: string }>('/challenges/resolve', {});
  }
}

export default ApiService;
