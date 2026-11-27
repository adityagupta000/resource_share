import { ReactElement } from 'react'
import { render as rtlRender, RenderOptions } from '@testing-library/react'

// Mock providers wrapper
const AllTheProviders = ({ children }: { children: React.ReactNode }) => {
  return <>{children}</>
}

const render = (
  ui: ReactElement<any>,
  options?: Omit<RenderOptions, 'wrapper'>
) => rtlRender(ui, { wrapper: AllTheProviders, ...options })

export * from '@testing-library/react'
export { render }

// Mock data generators
export const mockUser = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  email: 'test@example.com',
  user_metadata: {
    name: 'Test User',
    roll_number: 'CS001',
    semester: 5,
    branch: 'CSE',
  },
  aud: 'authenticated',
  created_at: new Date().toISOString(),
}

export const mockProfile = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  email: 'test@example.com',
  name: 'Test User',
  roll_number: 'CS001',
  semester: 5,
  branch: 'CSE',
  role: 'student',
  reputation_score: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export const mockResource = {
  id: 'res-123',
  title: 'Data Structures Notes',
  description: 'Comprehensive notes on data structures',
  category: 'notes' as const,
  file_url: 'https://storage.example.com/file.pdf',
  uploaded_by: mockUser.id,
  semester: 5,
  branch: 'CSE',
  downloads: 10,
  verified: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export const mockAssignment = {
  id: 'assign-123',
  title: 'Complete Lab Assignment',
  description: 'Lab assignment on data structures',
  user_id: mockUser.id,
  priority: 'high' as const,
  status: 'pending' as const,
  due_date: new Date(Date.now() + 86400000).toISOString(),
  reminder_sent: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export const mockFeedback = {
  id: 'feedback-123',
  user_id: mockUser.id,
  type: 'bug' as const,
  title: 'UI rendering issue',
  description: 'Dashboard not loading properly',
  status: 'open' as const,
  priority: 'high' as const,
  admin_notes: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export const mockLostItem = {
  id: 'lost-123',
  user_id: mockUser.id,
  title: 'Blue Backpack',
  description: 'Blue backpack with laptop inside',
  category: 'backpack',
  location: 'Library Building',
  status: 'lost' as const,
  image_urls: ['https://storage.example.com/image.jpg'],
  reward_offered: true,
  reward_amount: 500,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export const mockSupabaseClient = {
  auth: {
    getSession: jest.fn(),
    getUser: jest.fn(),
    signOut: jest.fn(),
  },
  from: jest.fn((table: string) => ({
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    data: [],
    error: null,
    count: jest.fn().mockReturnThis(),
  })),
  storage: {
    from: jest.fn((bucket: string) => ({
      upload: jest.fn(),
      download: jest.fn(),
      list: jest.fn(),
      remove: jest.fn(),
    })),
  },
}

export const mockRequest = (
  method: string = 'GET',
  url: string = 'http://localhost:3000/api/test'
) => {
  return {
    method,
    url: new URL(url),
    headers: new Map([['content-type', 'application/json']]),
    json: jest.fn(),
    text: jest.fn(),
    clone: jest.fn(),
  } as unknown as Request
}
