import type { PrismaClient } from "@smartcampus/database";

export async function getStudentClassIds(prisma: PrismaClient, userId: string): Promise<string[]> {
  const rows = await prisma.classMembership.findMany({
    where: {
      studentId: userId,
      status: { in: ["active", "approved"] },
    },
    select: { classId: true },
  });
  return rows.map((r) => r.classId);
}

export async function getCrClassIds(prisma: PrismaClient, userId: string): Promise<string[]> {
  const rows = await prisma.associationClass.findMany({
    where: { crId: userId },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function getTeacherClassIds(prisma: PrismaClient, userId: string): Promise<string[]> {
  const rows = await prisma.associationClass.findMany({
    where: { teacherId: userId },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
