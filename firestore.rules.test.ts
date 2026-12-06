import fs from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, serverTimestamp } from 'firebase/firestore'

const PROJECT_ID = 'cogent-epoch-4drm3'

async function runTests() {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  })

  try {
    const teacherCtx = testEnv.authenticatedContext('teacher_uid', {
      email: 'mohappsali@gmail.com',
      email_verified: true,
    })
    const spoofedTeacherCtx = testEnv.authenticatedContext('spoof_uid', {
      email: 'mohappsali@gmail.com',
      email_verified: false,
    })
    const studentACtx = testEnv.authenticatedContext('student_a', {
      email: 'student.a@example.com',
      email_verified: true,
    })
    const studentBCtx = testEnv.authenticatedContext('student_b', {
      email: 'student.b@example.com',
      email_verified: true,
    })

    // Seed teacher admin & sample docs under security rules disabled
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, 'students', 'STU001'), {
        name: 'أحمد علي',
        grade: 'الصف الأول',
        level: 'easy',
        levelName: 'سهل',
        note: '',
        phone: '966500000001',
        active: true,
        createdBy: 'teacher_uid',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await setDoc(doc(db, 'attempts', 'att_pub_b'), {
        studentId: 'student_b',
        studentName: 'سارة',
        textId: 'e01',
        title: 'أسرتي',
        target: 'أحب أمي وأبي',
        level: 'easy',
        levelName: 'سهل',
        words: 4,
        mode: 'test',
        transcript: 'أحب أمي وأبي',
        score: 95,
        status: 'published',
        teacherNote: 'ممتاز',
        createdBy: 'student_b',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await setDoc(doc(db, 'attempts', 'att_draft_a'), {
        studentId: 'student_a',
        studentName: 'عمر',
        textId: 'e01',
        title: 'أسرتي',
        target: 'أحب أمي وأبي',
        level: 'easy',
        levelName: 'سهل',
        words: 4,
        mode: 'test',
        transcript: 'أحب أمي',
        score: 80,
        status: 'draft',
        createdBy: 'student_a',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    })

    // 1. Admin self-escalation rejected
    await assertFails(setDoc(doc(studentACtx.firestore(), 'admins', 'student_a'), {
      email: 'student.a@example.com',
      role: 'owner',
      displayName: 'Attacker',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 2. Unverified email spoof rejected
    await assertFails(setDoc(doc(spoofedTeacherCtx.firestore(), 'admins', 'spoof_uid'), {
      email: 'mohappsali@gmail.com',
      role: 'owner',
      displayName: 'Spoof',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 3. Ghost shadow field rejected on texts_easy
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'texts_easy', 'txt_ghost'), {
      title: 'نص تجريبي',
      text: 'أُحِبُّ أُمِّي وَأَبِي.',
      level: 'easy',
      levelName: 'سهل',
      topic: 'الأسرة',
      tip: 'نصيحة',
      words: 3,
      active: true,
      isOfficial: true,
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 4. Tier word-count bypass rejected (easy > 11 words)
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'texts_easy', 'txt_overflow'), {
      title: 'نص طويل',
      text: 'أُحِبُّ أُمِّي وَأَبِي.',
      level: 'easy',
      levelName: 'سهل',
      topic: 'الأسرة',
      tip: '',
      words: 25,
      active: true,
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 5. Student curriculum tamper rejected
    await assertFails(setDoc(doc(studentACtx.firestore(), 'texts_medium', 'txt_hack'), {
      title: 'نص',
      text: 'نص',
      level: 'medium',
      levelName: 'متوسط',
      topic: 'عام',
      tip: '',
      words: 15,
      active: true,
      createdBy: 'student_a',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 6. 1.5KB ID poisoning rejected
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'texts_easy', 'a'.repeat(300)), {
      title: 'نص',
      text: 'أُحِبُّ أُمِّي.',
      level: 'easy',
      levelName: 'سهل',
      topic: 'عام',
      tip: '',
      words: 2,
      active: true,
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 7. Roster PII get & list rejected for students
    await assertFails(getDoc(doc(studentACtx.firestore(), 'students', 'STU001')))
    await assertFails(getDocs(collection(studentACtx.firestore(), 'students')))

    // 8. Cross-student attempt creation rejected
    await assertFails(setDoc(doc(studentACtx.firestore(), 'attempts', 'att_spoof'), {
      studentId: 'student_b',
      studentName: 'Student B',
      textId: 'e01',
      title: 'أسرتي',
      target: 'أحب أمي',
      level: 'easy',
      levelName: 'سهل',
      words: 2,
      mode: 'test',
      transcript: 'أحب أمي',
      score: 90,
      status: 'draft',
      createdBy: 'student_a',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 9. Student cannot self-publish attempt
    await assertFails(updateDoc(doc(studentACtx.firestore(), 'attempts', 'att_draft_a'), {
      status: 'published',
      updatedAt: serverTimestamp(),
    }))

    // 10. Client timestamp forgery rejected
    await assertFails(setDoc(doc(studentACtx.firestore(), 'attempts', 'att_time_spoof'), {
      studentId: 'student_a',
      studentName: 'عمر',
      textId: 'e01',
      title: 'أسرتي',
      target: 'أحب أمي',
      level: 'easy',
      levelName: 'سهل',
      words: 2,
      mode: 'test',
      transcript: 'أحب أمي',
      score: 90,
      status: 'draft',
      createdBy: 'student_a',
      createdAt: new Date('2020-01-01T00:00:00Z'),
      updatedAt: serverTimestamp(),
    }))

    // 11. Out-of-bounds score rejected
    await assertFails(setDoc(doc(studentACtx.firestore(), 'attempts', 'att_bad_score'), {
      studentId: 'student_a',
      studentName: 'عمر',
      textId: 'e01',
      title: 'أسرتي',
      target: 'أحب أمي',
      level: 'easy',
      levelName: 'سهل',
      words: 2,
      mode: 'test',
      transcript: 'أحب أمي',
      score: 150,
      status: 'draft',
      createdBy: 'student_a',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 12. Blanket query scraping rejected; owner-scoped query allowed
    await assertFails(getDocs(collection(studentACtx.firestore(), 'attempts')))
    await assertFails(getDoc(doc(studentACtx.firestore(), 'attempts', 'att_pub_b')))
    await assertSucceeds(getDocs(query(collection(studentACtx.firestore(), 'attempts'), where('studentId', '==', 'student_a'))))
    await assertSucceeds(getDocs(collection(teacherCtx.firestore(), 'students')))
    await assertSucceeds(getDocs(collection(studentBCtx.firestore(), 'texts_easy')))

    // 13. Teacher cannot create student enrollments, attempts, or assignments targeting teacher_uid or reserved IDs
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'enrollments', 'stu_teacher_uid'), {
      status: 'linked',
      studentId: 'teacher_uid',
      studentName: 'المعلم',
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'attempts', 'att_teacher_self'), {
      studentId: 'teacher_uid',
      studentName: 'المعلم',
      textId: 'e01',
      title: 'أسرتي',
      target: 'أحب أمي',
      level: 'easy',
      levelName: 'سهل',
      words: 2,
      mode: 'test',
      transcript: 'أحب أمي',
      score: 95,
      status: 'draft',
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'assignments', 'asg_teacher_self'), {
      studentId: 'teacher_uid',
      textId: 'e01',
      title: 'أسرتي',
      text: 'أحب أمي وأبي',
      words: 3,
      level: 'easy',
      levelName: 'سهل',
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))
    await assertFails(setDoc(doc(teacherCtx.firestore(), 'assignments', 'asg_broadcast'), {
      studentId: 'all',
      textId: 'e01',
      title: 'أسرتي',
      text: 'أحب أمي وأبي',
      words: 3,
      level: 'easy',
      levelName: 'سهل',
      createdBy: 'teacher_uid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }))

    // 14. Practice reports & attempts private to owning student; teacher blocked
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, 'reports', 'rpt_practice_a'), {
        attemptId: 'att_practice_a',
        reportNumber: 'FHM-20261206-AAAAAA',
        studentId: 'student_a',
        studentName: 'عمر',
        textId: 'e01',
        title: 'أسرتي',
        target: 'أحب أمي وأبي',
        transcript: 'أحب أمي وأبي',
        level: 'easy',
        levelName: 'سهل',
        mode: 'practice',
        score: 88,
        status: 'draft',
        isTeacherApproved: false,
        createdBy: 'student_a',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await setDoc(doc(db, 'reports', 'rpt_test_b'), {
        attemptId: 'att_pub_b',
        reportNumber: 'FHM-20261206-BBBBBB',
        studentId: 'student_b',
        studentName: 'سارة',
        textId: 'e01',
        title: 'أسرتي',
        target: 'أحب أمي وأبي',
        transcript: 'أحب أمي وأبي',
        level: 'easy',
        levelName: 'سهل',
        mode: 'test',
        score: 95,
        status: 'draft',
        isTeacherApproved: false,
        createdBy: 'student_b',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    })
    await assertFails(getDoc(doc(teacherCtx.firestore(), 'reports', 'rpt_practice_a')))
    await assertFails(getDoc(doc(studentBCtx.firestore(), 'reports', 'rpt_practice_a')))
    await assertSucceeds(getDoc(doc(studentACtx.firestore(), 'reports', 'rpt_practice_a')))
    await assertSucceeds(getDoc(doc(teacherCtx.firestore(), 'reports', 'rpt_test_b')))
  } finally {
    await testEnv.cleanup()
  }
}

runTests().catch((err) => {
  console.error(err)
  process.exit(1)
})
