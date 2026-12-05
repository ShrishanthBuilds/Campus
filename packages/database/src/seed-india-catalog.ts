import type { PrismaClient } from "../generated/prisma/client.js";
import { loadDatabaseEnv } from "./env.js";
import { createDatabaseClientFromEnv } from "./client.js";

interface CollegeDef {
  readonly code: string;
  readonly name: string;
  readonly universityCode: string;
  readonly kind: "college" | "university";
  readonly sortOrder: number;
  readonly branchGroup: "engineering" | "medical" | "multi";
}

const UNIVERSITIES = [
  { code: "VTU", name: "Visvesvaraya Technological University (VTU)" },
  { code: "RGUHS", name: "Rajiv Gandhi University of Health Sciences (RGUHS)" },
  { code: "BCU", name: "Bengaluru City University" },
  { code: "INI", name: "Institutes of National Importance (IIT / NIT / AIIMS)" },
  { code: "DEEMED", name: "Deemed & Private Universities (India)" },
] as const;

const COLLEGES: readonly CollegeDef[] = [
  {
    code: "VVIT-BLR",
    name: "Vijay Vittala Institute of Technology",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 1,
    branchGroup: "engineering",
  },
  {
    code: "RVCE-BLR",
    name: "R.V. College of Engineering (RVCE)",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 10,
    branchGroup: "engineering",
  },
  {
    code: "BMSCE-BLR",
    name: "BMS College of Engineering",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 11,
    branchGroup: "engineering",
  },
  {
    code: "MSRIT-BLR",
    name: "M.S. Ramaiah Institute of Technology",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 12,
    branchGroup: "engineering",
  },
  {
    code: "DSCE-BLR",
    name: "Dayananda Sagar College of Engineering",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 13,
    branchGroup: "engineering",
  },
  {
    code: "NMIT-BLR",
    name: "Nitte Meenakshi Institute of Technology",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 14,
    branchGroup: "engineering",
  },
  {
    code: "CMRIT-BLR",
    name: "CMR Institute of Technology",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 15,
    branchGroup: "engineering",
  },
  {
    code: "SMVIT-BLR",
    name: "Sir M. Visvesvaraya Institute of Technology",
    universityCode: "VTU",
    kind: "college",
    sortOrder: 16,
    branchGroup: "engineering",
  },
  {
    code: "PESU-BLR",
    name: "PES University",
    universityCode: "DEEMED",
    kind: "university",
    sortOrder: 20,
    branchGroup: "multi",
  },
  {
    code: "MIT-MNP",
    name: "Manipal Institute of Technology",
    universityCode: "DEEMED",
    kind: "college",
    sortOrder: 21,
    branchGroup: "engineering",
  },
  {
    code: "NITK-SUR",
    name: "National Institute of Technology Karnataka (NITK Surathkal)",
    universityCode: "INI",
    kind: "college",
    sortOrder: 22,
    branchGroup: "engineering",
  },
  {
    code: "IITB-MUM",
    name: "Indian Institute of Technology Bombay (IIT Bombay)",
    universityCode: "INI",
    kind: "university",
    sortOrder: 23,
    branchGroup: "engineering",
  },
  {
    code: "IITD-DEL",
    name: "Indian Institute of Technology Delhi (IIT Delhi)",
    universityCode: "INI",
    kind: "university",
    sortOrder: 24,
    branchGroup: "engineering",
  },
  {
    code: "IITM-CHE",
    name: "Indian Institute of Technology Madras (IIT Madras)",
    universityCode: "INI",
    kind: "university",
    sortOrder: 25,
    branchGroup: "engineering",
  },
  {
    code: "AIIMS-DEL",
    name: "All India Institute of Medical Sciences (AIIMS New Delhi)",
    universityCode: "INI",
    kind: "college",
    sortOrder: 30,
    branchGroup: "medical",
  },
  {
    code: "BMCRI-BLR",
    name: "Bangalore Medical College and Research Institute (BMCRI)",
    universityCode: "RGUHS",
    kind: "college",
    sortOrder: 31,
    branchGroup: "medical",
  },
  {
    code: "SJMC-BLR",
    name: "St. John's Medical College",
    universityCode: "RGUHS",
    kind: "college",
    sortOrder: 32,
    branchGroup: "medical",
  },
  {
    code: "KIMS-BLR",
    name: "Kempegowda Institute of Medical Sciences (KIMS)",
    universityCode: "RGUHS",
    kind: "college",
    sortOrder: 33,
    branchGroup: "medical",
  },
  {
    code: "KMC-MNP",
    name: "Kasturba Medical College (KMC Manipal)",
    universityCode: "DEEMED",
    kind: "college",
    sortOrder: 34,
    branchGroup: "medical",
  },
  {
    code: "CMC-VEL",
    name: "Christian Medical College (CMC Vellore)",
    universityCode: "DEEMED",
    kind: "college",
    sortOrder: 35,
    branchGroup: "medical",
  },
  {
    code: "CHRIST-BLR",
    name: "Christ University, Bengaluru",
    universityCode: "DEEMED",
    kind: "university",
    sortOrder: 40,
    branchGroup: "multi",
  },
  {
    code: "SJU-BLR",
    name: "St. Joseph's University, Bengaluru",
    universityCode: "BCU",
    kind: "university",
    sortOrder: 41,
    branchGroup: "multi",
  },
];

const BRANCH_TEMPLATES: Record<
  CollegeDef["branchGroup"],
  ReadonlyArray<{ code: string; name: string }>
> = {
  engineering: [
    { code: "CSE", name: "Computer Science & Engineering" },
    { code: "AIML", name: "Artificial Intelligence & Machine Learning" },
    { code: "DS", name: "Data Science & Engineering" },
    { code: "ISE", name: "Information Science & Engineering" },
    { code: "ECE", name: "Electronics & Communication Engineering" },
    { code: "EEE", name: "Electrical & Electronics Engineering" },
    { code: "ME", name: "Mechanical Engineering" },
    { code: "CE", name: "Civil Engineering" },
    { code: "AE", name: "Aerospace Engineering" },
    { code: "BT", name: "Biotechnology" },
    { code: "CHE", name: "Chemical Engineering" },
    { code: "RA", name: "Robotics & Automation" },
  ],
  medical: [
    { code: "MBBS", name: "MBBS (Medicine & Surgery)" },
    { code: "BDS", name: "BDS (Dental Surgery)" },
    { code: "BAMS", name: "BAMS (Ayurvedic Medicine)" },
    { code: "BHMS", name: "BHMS (Homeopathic Medicine)" },
    { code: "NURS", name: "B.Sc Nursing" },
    { code: "PHARM", name: "B.Pharm (Pharmacy)" },
    { code: "BPT", name: "BPT (Physiotherapy)" },
  ],
  multi: [
    { code: "CSE", name: "Computer Science & Engineering" },
    { code: "BCA", name: "Bachelor of Computer Applications (BCA)" },
    { code: "MCA", name: "Master of Computer Applications (MCA)" },
    { code: "BBA", name: "Bachelor of Business Administration (BBA)" },
    { code: "MBA", name: "Master of Business Administration (MBA)" },
    { code: "BCOM", name: "Bachelor of Commerce (B.Com)" },
    { code: "BSC", name: "Bachelor of Science (B.Sc)" },
    { code: "BA", name: "Bachelor of Arts (B.A)" },
    { code: "LLB", name: "Law (BA LLB / LLB)" },
  ],
};

export async function seedIndiaCatalog(prisma: PrismaClient): Promise<void> {
  // Remove school / Class 1-12 entries so only degree institutions remain
  const schoolColleges = await prisma.college.findMany({
    where: { kind: "school" },
    select: { id: true },
  });
  for (const sc of schoolColleges) {
    try {
      const branches = await prisma.branch.findMany({
        where: { collegeId: sc.id },
        select: { id: true },
      });
      const bIds = branches.map((b) => b.id);
      if (bIds.length > 0) {
        await prisma.section.deleteMany({ where: { branchId: { in: bIds } } });
        await prisma.semester.deleteMany({ where: { branchId: { in: bIds } } });
        await prisma.branch.deleteMany({ where: { id: { in: bIds } } });
      }
      await prisma.college.delete({ where: { id: sc.id } });
    } catch {
      // Keep if referenced by existing user records
    }
  }
  await prisma.university.deleteMany({ where: { code: "CBSE" } }).catch(() => undefined);

  const uniMap = new Map<string, string>();
  for (const u of UNIVERSITIES) {
    const row = await prisma.university.upsert({
      where: { code: u.code },
      create: { code: u.code, name: u.name },
      update: { name: u.name },
    });
    uniMap.set(u.code, row.id);
  }

  for (const c of COLLEGES) {
    const universityId = uniMap.get(c.universityCode)!;
    const college = await prisma.college.upsert({
      where: { code: c.code },
      create: {
        code: c.code,
        name: c.name,
        universityId,
        kind: c.kind,
        sortOrder: c.sortOrder,
      },
      update: {
        name: c.name,
        kind: c.kind,
        sortOrder: c.sortOrder,
      },
    });

    const templates = BRANCH_TEMPLATES[c.branchGroup];
    for (const b of templates) {
      const branchCode = `${c.code}-${b.code}`;
      const branch = await prisma.branch.upsert({
        where: { code: branchCode },
        create: {
          collegeId: college.id,
          code: branchCode,
          name: b.name,
        },
        update: { name: b.name },
      });

      // Seed active semesters & sections for VVIT and primary branches if missing
      const semCount = await prisma.semester.count({ where: { branchId: branch.id } });
      if (semCount === 0) {
        const startsAt = new Date("2026-08-01T00:00:00.000Z");
        const endsAt = new Date("2027-06-30T00:00:00.000Z");
        for (let s = 1; s <= 4; s += 1) {
          const sem = await prisma.semester.create({
            data: {
              branchId: branch.id,
              code: `SEM-${s}`,
              name: `Semester ${s}`,
              academicYear: "2026-27",
              startsAt,
              endsAt,
              isActive: true,
            },
          });
          await prisma.section.createMany({
            data: [
              { branchId: branch.id, semesterId: sem.id, code: "A", name: "Section A" },
              { branchId: branch.id, semesterId: sem.id, code: "B", name: "Section B" },
            ],
            skipDuplicates: true,
          });
        }
      }
    }
  }
}

async function main(): Promise<void> {
  loadDatabaseEnv();
  const prisma = createDatabaseClientFromEnv();
  try {
    await seedIndiaCatalog(prisma);
    process.stdout.write(
      "Seeded Indian colleges (VVIT first), schools, and all academic branches.\n",
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();
