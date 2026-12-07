import 'dotenv/config';
import { createPrisma } from '../src/config/database.js';
import { universityEmail } from '../src/shared/validation.js';
const db=createPrisma(process.env.DATABASE_URL!);
try {
 for(const code of ['MODERATOR','ADMIN'] as const)await db.accessRole.upsert({where:{code},create:{code},update:{}});
 for(const [code,name] of [['SWE','Software Engineering'],['CSE','Computer Science and Engineering'],['BBA','Business Administration']])await db.department.upsert({where:{code:code!},create:{code:code!,name:name!},update:{}});
 for(const name of ['TypeScript','JavaScript','Python','React','Next.js','Node.js','UI Design','Business Planning','Marketing','Research'])await db.skill.upsert({where:{name},create:{name},update:{}});
 for(const name of ['Entrepreneurship','Web Development','Research','Career Development','Design','Community Learning'])await db.interest.upsert({where:{name},create:{name},update:{}});
 if(process.env.BOOTSTRAP_ADMIN_EMAIL){const email=universityEmail.parse(process.env.BOOTSTRAP_ADMIN_EMAIL);const account=await db.account.findUnique({where:{email}});if(!account?.emailVerifiedAt || account.status!=='ACTIVE')throw new Error('Bootstrap admin must already be an active email-verified account');const role=await db.accessRole.findUniqueOrThrow({where:{code:'ADMIN'}});await db.accountRole.upsert({where:{accountId_accessRoleId:{accountId:account.id,accessRoleId:role.id}},create:{accountId:account.id,accessRoleId:role.id},update:{}});}
} finally {await db.$disconnect();}
