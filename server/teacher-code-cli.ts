import fs from 'node:fs'
import path from 'node:path'

function loadLocalEnv() {
  for (const file of ['.env', '.env.local']) {
    const fullPath = path.join(process.cwd(), file)
    if (!fs.existsSync(fullPath)) continue
    try {
      if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile(fullPath)
      }
    } catch { /* ignore */ }
  }
}
loadLocalEnv()

import { getDb } from './db.js'
import {
  createTeacherWithAccessCode,
  rotateTeacherAccessCode,
  revokeTeacherAccessCode,
  listTeacherAccessCodes,
} from './teacher-codes.js'

function parseFlags(args: string[]) {
  const flags: Record<string, string> = {}
  const positional: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]
    if (token.startsWith('--')) {
      const key = token.slice(2)
      const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true'
      flags[key] = val
    } else {
      positional.push(token)
    }
  }
  return { flags, positional }
}

function printUsage() {
  console.log(`
إدارة رموز دخول المعلمين (FAHEEM AI)
====================================
الاستخدام:
  npm run teacher:code -- create [--name "اسم المعلم"] [--role owner|teacher] [--teacher-id "tea_..."] [--label "وصف"]
  npm run teacher:code -- rotate <teacherId> [--label "وصف"]
  npm run teacher:code -- revoke --code-id <codeId> | --teacher-id <teacherId>
  npm run teacher:code -- list
`)
}

function main() {
  const [, , command = 'help', ...rest] = process.argv
  const { flags, positional } = parseFlags(rest)
  getDb()

  switch (command) {
    case 'create': {
      const role = flags.role === 'teacher' ? 'teacher' : 'owner'
      const result = createTeacherWithAccessCode({
        displayName: flags.name || (role === 'owner' ? 'معلم الفصل' : 'معلم'),
        role,
        teacherId: flags['teacher-id'] || positional[0],
        label: flags.label || 'الرمز الأساسي',
        createdBy: 'cli',
      })
      console.log('\nتم إنشاء رمز دخول المعلم وحفظه مشفّراً في قاعدة البيانات بنجاح.')
      console.log(`- معرّف المعلم : ${result.teacher.id}`)
      console.log(`- الاسم        : ${result.teacher.display_name}`)
      console.log(`- الصلاحية     : ${result.teacher.role}`)
      console.log(`- رمز الدخول   : ${result.plaintextCode}`)
      console.log('\nتنبيه أمني: لن يظهر هذا الرمز مرة أخرى. احفظه في مكان آمن ولا تضعه داخل الكود المصدري أو Git.\n')
      break
    }

    case 'rotate': {
      const teacherId = flags['teacher-id'] || positional[0]
      if (!teacherId) {
        console.error('خطأ: يرجى تحديد معرّف المعلم: npm run teacher:code -- rotate <teacherId>')
        process.exitCode = 1
        return
      }
      const result = rotateTeacherAccessCode({
        teacherId,
        label: flags.label,
        actorId: 'cli',
      })
      console.log('\nتم تجديد رمز دخول المعلم وإلغاء الرمز السابق فوراً.')
      console.log(`- معرّف المعلم : ${result.teacher.id}`)
      console.log(`- الاسم        : ${result.teacher.display_name}`)
      console.log(`- الرمز الجديد : ${result.plaintextCode}`)
      console.log('\nتنبيه أمني: لن يظهر هذا الرمز مرة أخرى. احفظه في مكان آمن.\n')
      break
    }

    case 'revoke': {
      const codeId = flags['code-id']
      const teacherId = flags['teacher-id'] || positional[0]
      if (!codeId && !teacherId) {
        console.error('خطأ: يرجى تحديد --code-id أو --teacher-id')
        process.exitCode = 1
        return
      }
      const res = revokeTeacherAccessCode({ codeId, teacherId })
      console.log(`\nتم إلغاء ${res.revokedCount} رمز/رموز للمعلم (${res.teacherId}) وإبطال جلساته الحالية.\n`)
      break
    }

    case 'list': {
      const data = listTeacherAccessCodes({ viewerId: 'cli', isOwner: true })
      console.log('\nقائمة حسابات المعلمين:')
      if (data.teachers.length === 0) {
        console.log('  (لا يوجد معلمون مسجلون بعد)')
      } else {
        for (const t of data.teachers) {
          console.log(`  • ${t.id} | ${t.displayName} | role=${t.role} | status=${t.status} | lastLogin=${t.lastLoginAt || '-'}`)
        }
      }
      console.log('\nالرموز المسجلة (البادئة المخفية فقط):')
      if (data.codes.length === 0) {
        console.log('  (لا توجد رموز مسجلة بعد)')
      } else {
        for (const c of data.codes) {
          console.log(`  • ${c.id} | teacher=${c.teacherId} | ${c.codePrefix} | status=${c.status} | label=${c.label}`)
        }
      }
      console.log('')
      break
    }

    default:
      printUsage()
      break
  }
}

main()
