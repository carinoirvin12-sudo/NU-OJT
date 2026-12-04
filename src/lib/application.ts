/** The student's OJT application form. One saved form per student. */
export const APP_KEY = "ojt_applications";

export type Person = { name: string; occupation: string };
export type School = { school: string; course: string; year: string };
export type WorkRow = { company: string; position: string; dates: string; remarks: string };
export type Contact = { name: string; contact: string; relation: string };

export const CIVIL_STATUS = ["Single", "Married", "Widowed", "Others"] as const;

export type Application = {
  studentId: string;
  /** Fresh signed URL for the 2x2 photo ("" = none yet). Never saved to the database. */
  photo: string;
  /** Path of the photo in the private "application-photos" bucket ("" = none yet). */
  photoPath: string;
  // Personal information
  fullName: string;
  dob: string;
  civilStatus: "" | (typeof CIVIL_STATUS)[number];
  civilOther: string;
  address: string;
  contactNo: string;
  email: string;
  sss: string;
  // Family background
  father: Person;
  mother: Person;
  spouse: Person;
  children: string;
  // Educational background
  elementary: School;
  highSchool: School;
  college: School;
  otherTraining: School;
  // Work experience
  work: WorkRow[];
  internship: string;
  hoursCompleted: string;
  // Skills
  computerSkills: string;
  otherSkills: string;
  // References (3) and emergency contact
  references: Contact[];
  emergency: { name: string; relation: string; contact: string; address: string };
  // Declaration
  signature: string;
  signedOn: string;
  /** ISO timestamp of the last save, "" if never saved */
  updatedAt: string;
};

const person = (): Person => ({ name: "", occupation: "" });
const school = (): School => ({ school: "", course: "", year: "" });
export const blankWork = (): WorkRow => ({ company: "", position: "", dates: "", remarks: "" });

export function blankApplication(studentId: string, fullName = ""): Application {
  return {
    studentId,
    photo: "",
    photoPath: "",
    fullName,
    dob: "",
    civilStatus: "",
    civilOther: "",
    address: "",
    contactNo: "",
    email: "",
    sss: "",
    father: person(),
    mother: person(),
    spouse: person(),
    children: "",
    elementary: school(),
    highSchool: school(),
    college: school(),
    otherTraining: school(),
    work: [blankWork()],
    internship: "",
    hoursCompleted: "",
    computerSkills: "",
    otherSkills: "",
    references: [
      { name: "", contact: "", relation: "" },
      { name: "", contact: "", relation: "" },
      { name: "", contact: "", relation: "" },
    ],
    emergency: { name: "", relation: "", contact: "", address: "" },
    signature: "",
    signedOn: "",
    updatedAt: "",
  };
}

/** Fills in anything missing, so a form saved by an older version of the app still opens. */
export function mergeApplication(blank: Application, saved?: Partial<Application>): Application {
  if (!saved) return blank;
  const merged = { ...blank, ...saved };
  if (!merged.work || merged.work.length === 0) merged.work = [blankWork()];
  return merged;
}