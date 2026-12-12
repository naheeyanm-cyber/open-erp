export type Role = 'employee' | 'manager' | 'hr' | 'admin'

export type Profile = {
  id: string
  email: string
  full_name: string
  role: Role
  job_title: string | null
  department: string | null
  manager_id: string | null
  joined_on: string | null
  work_start_time: string | null
  phone: string | null
  is_active: boolean
}

export const DOC_CATEGORIES = [
  ['tax_return', 'Tax return'],
  ['certificate', 'Certificate'],
  ['release_letter', 'Release letter'],
  ['experience_letter', 'Experience letter'],
  ['payslip', 'Payslip'],
  ['contract', 'Contract'],
  ['id_document', 'ID document'],
  ['policy', 'Company policy'],
  ['other', 'Other'],
] as const

export const categoryLabel = (c: string) => DOC_CATEGORIES.find(([k]) => k === c)?.[1] ?? c

export type FormField = {
  name: string
  label: string
  type: 'text' | 'textarea' | 'number' | 'select' | 'checkbox' | 'date'
  options?: string[]
  required?: boolean
}
