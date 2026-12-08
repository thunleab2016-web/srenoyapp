import { relations } from 'drizzle-orm';
import { boolean, integer, jsonb, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

// Authenticated Firebase users synchronized to Cloud SQL
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('staff'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Staff directory records stored in PostgreSQL
export const employees = pgTable('employees', {
  id: text('id').primaryKey(),
  nameKh: text('name_kh').notNull(),
  nameLatin: text('name_latin'),
  gender: text('gender'),
  duty: text('duty'),
  level: text('level'),
  subject: text('subject'),
  phone: text('phone'),
  homeroomClass: text('homeroom_class'),
  isDenied: boolean('is_denied').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Staff attendance records stored in PostgreSQL
export const attendanceRecords = pgTable('attendance_records', {
  id: text('id').primaryKey(),
  date: text('date').notNull(), // YYYY-MM-DD
  time: text('time').notNull(), // HH:mm:ss
  employeeName: text('employee_name').notNull(),
  session: text('session').notNull(),
  type: text('type').notNull(),
  status: text('status').notNull(),
  distance: text('distance'),
  method: text('method'),
  reason: text('reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Saved report date ranges / academic terms per user
export const savedReportRanges = pgTable('saved_report_ranges', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(),
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(), // YYYY-MM-DD
  dutyFilter: text('duty_filter').notNull().default('ALL'),
  employeeFilter: text('employee_filter').notNull().default('ALL'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Full school state snapshot mirror for resilient relational persistence
export const appSnapshots = pgTable('app_snapshots', {
  id: serial('id').primaryKey(),
  snapshotKey: text('snapshot_key').notNull().unique(),
  payload: jsonb('payload').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  savedReportRanges: many(savedReportRanges),
}));

export const savedReportRangesRelations = relations(savedReportRanges, ({ one }) => ({
  owner: one(users, {
    fields: [savedReportRanges.userId],
    references: [users.id],
  }),
}));
