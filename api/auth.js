// Vercel Serverless: 회원가입, 로그인 및 병원 프로필 클라우드 동기화 API - Supabase 영구 연동
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';
const MASTER_SECRET_KEY = process.env.MASTER_SECRET_KEY || 'gsx13009@#';
const TEST_ACCOUNT_EMAILS = ['toss-test@todak.com', 'hayabusak@hotmail.com', 'hayabusak@naver.com'];
const EXEMPT_TEST_PHONES = ['01093442378'];
const EARLYBIRD_CONFIG_ID = 'system_earlybird_config';
const WITHDRAWN_PHONES_ID = 'system_withdrawn_phones';
const BILLING_SCHEDULES_ID = 'system_billing_schedules';
const DEFAULT_EARLYBIRD_CONFIG = {
  earlyBirdActive: true,
  earlyBirdLimit: 50,
  closedAt: null,
  updatedAt: null
};

async function supabaseQuery(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${endpoint}`;
  const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    'Prefer': options.prefer || 'return=representation',
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, error: errText };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

global._usersCache = global._usersCache || {};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const action = req.query.action || req.body?.action;

  // 0. 얼리버드 50명 한정 & 정가 전환 전역 설정 (GET/POST /api/auth?action=earlybird_config)
  if (action === 'earlybird_config') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    if (req.method === 'GET') {
      let config = { ...DEFAULT_EARLYBIRD_CONFIG };
      try {
        const sbRes = await supabaseQuery(`reports?id=eq.${EARLYBIRD_CONFIG_ID}&select=raw_data`);
        if (sbRes.ok && Array.isArray(sbRes.data) && sbRes.data.length > 0 && sbRes.data[0].raw_data) {
          config = { ...DEFAULT_EARLYBIRD_CONFIG, ...sbRes.data[0].raw_data };
        }
      } catch (e) { }

      let paidCount = 0;
      try {
        const usersRes = await supabaseQuery('users?select=email,billing_key');
        if (usersRes.ok && Array.isArray(usersRes.data)) {
          paidCount = usersRes.data.filter(u =>
            u.billing_key &&
            !TEST_ACCOUNT_EMAILS.includes((u.email || '').trim().toLowerCase())
          ).length;
        }
      } catch (e) { }

      const limit = Number(config.earlyBirdLimit) || 50;
      const remainingSlots = Math.max(0, limit - paidCount);
      res.status(200).json({
        success: true,
        config: {
          ...config,
          paidCount,
          remainingSlots
        }
      });
      return;
    }

    if (req.method === 'POST') {
      const { masterKey, earlyBirdActive, earlyBirdLimit } = req.body || {};
      if (!masterKey || masterKey !== MASTER_SECRET_KEY) {
        res.status(403).json({ error: '마스터 관리자 인증이 올바르지 않습니다.' });
        return;
      }

      const isActive = earlyBirdActive !== false;
      const limitNum = Number(earlyBirdLimit) > 0 ? Number(earlyBirdLimit) : 50;
      const nowIso = new Date().toISOString();

      const nextConfig = {
        earlyBirdActive: isActive,
        earlyBirdLimit: limitNum,
        closedAt: isActive ? null : nowIso,
        updatedAt: nowIso
      };

      const sbRes = await supabaseQuery('reports', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: JSON.stringify({
          id: EARLYBIRD_CONFIG_ID,
          hospital_name: '__SYSTEM__',
          patient_name: '__SYSTEM_CONFIG__',
          next_visit_date: '',
          raw_data: nextConfig,
          created_at: nowIso
        })
      });

      if (!sbRes.ok) {
        res.status(500).json({ error: '설정 저장에 실패했습니다.', details: sbRes });
        return;
      }

      res.status(200).json({ success: true, config: nextConfig });
      return;
    }

    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  // 1. 회원가입 (POST /api/auth?action=signup)
  if (req.method === 'POST' && action === 'signup') {
    const { email, password, doctorName, hospitalName, phone, plan } = req.body || {};
    if (!email || !password || !hospitalName) {
      res.status(400).json({ error: '필수 가입 정보(이메일, 비밀번호, 병원명)가 누락되었습니다.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');

    // 🛡️ 방어 ①: 동일 병원 전화번호 중복 가입(체리피커) 차단 (현재 회원 + 탈퇴 이력 포함)
    if (cleanPhone.length >= 8 && !EXEMPT_TEST_PHONES.includes(cleanPhone)) {
      try {
        const phoneRes = await supabaseQuery('users?select=email,phone');
        if (phoneRes.ok && Array.isArray(phoneRes.data)) {
          const dup = phoneRes.data.find(u => (u.phone || '').replace(/[^0-9]/g, '') === cleanPhone);
          if (dup) {
            res.status(409).json({ error: '이미 무료체험 또는 가입 이력이 있는 병원 전화번호입니다. 기존 계정으로 로그인해 주세요.' });
            return;
          }
        }
        const wdRes = await supabaseQuery(`reports?id=eq.${WITHDRAWN_PHONES_ID}&select=raw_data`);
        const wdPhones = (wdRes.ok && Array.isArray(wdRes.data) && Array.isArray(wdRes.data[0]?.raw_data?.phones))
          ? wdRes.data[0].raw_data.phones
          : [];
        if (wdPhones.includes(cleanPhone)) {
          res.status(409).json({ error: '이미 무료체험 또는 가입 이력이 있는 병원 전화번호입니다. 재가입이 필요하신 경우 고객센터로 문의해 주세요.' });
          return;
        }
      } catch (e) { }
    }

    const newUser = {
      email: cleanEmail,
      password,
      doctorName: (doctorName || '원장').trim(),
      hospitalName: hospitalName.trim(),
      phone: (phone || '').trim(),
      plan: plan || 'Pro',
      joinedAt: new Date().toISOString()
    };

    // Supabase users 테이블에 저장 (없으면 insert, 있으면 upsert)
    let dbInsertError = null;
    try {
      const dbInsertRes = await supabaseQuery('users', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify({
          email: cleanEmail,
          password: password,
          doctor_name: newUser.doctorName,
          hospital_name: newUser.hospitalName,
          phone: newUser.phone,
          plan: newUser.plan,
          updated_at: new Date().toISOString()
        })
      });
      if (!dbInsertRes.ok) {
        dbInsertError = dbInsertRes.error || dbInsertRes.status;
      }
    } catch (dbErr) {
      dbInsertError = dbErr.message;
      console.warn('Supabase users signup error:', dbErr);
    }

    if (dbInsertError) {
      res.status(500).json({ error: 'DB 회원 등록 실패: ' + JSON.stringify(dbInsertError) });
      return;
    }

    global._usersCache[cleanEmail] = newUser;
    res.status(200).json({ success: true, user: newUser });
    return;
  }

  // 2. 로그인 (POST /api/auth?action=login)
  if (req.method === 'POST' && action === 'login') {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: '이메일과 비밀번호를 입력해 주세요.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    let user = global._usersCache[cleanEmail];

    // 🌟 토스페이먼츠 심사관 전용 테스트 계정 100% 무조건 보장
    if (cleanEmail === 'toss-test@todak.com' && password === 'toss1234!') {
      const tossUser = {
        email: 'toss-test@todak.com',
        doctorName: '심사관 (테스트)',
        hospitalName: '토스심사테스트의원',
        phone: '010-9344-2378',
        plan: 'Standard',
        naverReviewUrl: '',
        logoUrl: '',
        isMaster: true,
        joinedAt: new Date().toISOString()
      };
      global._usersCache[cleanEmail] = tossUser;
      res.status(200).json({ success: true, user: tossUser, message: '토스페이먼츠 심사용 로그인 성공' });
      return;
    }


    // 1) Supabase DB에서 최신 회원정보 조회
    let dbError = null;
    try {
      const dbRes = await supabaseQuery(`users?email=eq.${encodeURIComponent(cleanEmail)}&select=*`);
      if (dbRes.ok && Array.isArray(dbRes.data) && dbRes.data.length > 0) {
        const row = dbRes.data[0];
        user = {
          email: row.email,
          password: row.password,
          doctorName: row.doctor_name || '원장',
          hospitalName: row.hospital_name || '',
          phone: row.phone || '',
          plan: row.plan || 'Pro',
          naverReviewUrl: row.naver_review_url || '',
          logoUrl: row.logo_url || '',
          joinedAt: row.created_at
        };
        global._usersCache[cleanEmail] = user;
      } else if (!dbRes.ok) {
        dbError = dbRes.error || dbRes.status;
      }
    } catch (e) {
      dbError = e.message;
      console.warn('Supabase login check failed:', e);
    }

    if (!user) {
      res.status(401).json({
        error: `등록되지 않은 이메일 주소입니다. 회원가입을 먼저 진행해 주세요.${dbError ? ' (DB 응답: ' + JSON.stringify(dbError) + ')' : ''}`
      });
      return;
    }

    if (user.password !== password) {
      res.status(401).json({ error: '비밀번호가 일치하지 않습니다.' });
      return;
    }

    res.status(200).json({ success: true, user });
    return;
  }

  // 3. 프로필 저장/업데이트 (POST /api/auth?action=update_profile)
  if (req.method === 'POST' && action === 'update_profile') {
    const { email, hospitalName, doctorName, phone, naverReviewUrl, logoUrl } = req.body || {};
    if (!email) {
      res.status(400).json({ error: '이메일이 필요합니다.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!global._usersCache[cleanEmail]) {
      global._usersCache[cleanEmail] = { email: cleanEmail };
    }
    if (hospitalName) global._usersCache[cleanEmail].hospitalName = hospitalName;
    if (doctorName) global._usersCache[cleanEmail].doctorName = doctorName;
    if (phone) global._usersCache[cleanEmail].phone = phone;
    if (naverReviewUrl !== undefined) global._usersCache[cleanEmail].naverReviewUrl = naverReviewUrl;
    if (logoUrl !== undefined) global._usersCache[cleanEmail].logoUrl = logoUrl;

    // Supabase users 테이블 업데이트 동기화
    try {
      const updateData = {
        updated_at: new Date().toISOString()
      };
      if (hospitalName) updateData.hospital_name = hospitalName;
      if (doctorName) updateData.doctor_name = doctorName;
      if (phone) updateData.phone = phone;
      if (naverReviewUrl !== undefined) updateData.naver_review_url = naverReviewUrl;
      if (logoUrl !== undefined) updateData.logo_url = logoUrl;

      await supabaseQuery(`users?email=eq.${encodeURIComponent(cleanEmail)}`, {
        method: 'PATCH',
        body: JSON.stringify(updateData)
      });
    } catch (e) {
      console.warn('Supabase users profile update error:', e);
    }

    res.status(200).json({ success: true, user: global._usersCache[cleanEmail] });
    return;
  }

  // 3-2. 회원 탈퇴 (POST /api/auth?action=withdraw)
  if (req.method === 'POST' && action === 'withdraw') {
    const { email } = req.body || {};
    if (!email) {
      res.status(400).json({ error: '이메일이 필요합니다.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const nowIso = new Date().toISOString();

    try {
      // 1) 기존 전화번호 확보 후 무료체험 재악용 방지 목록에 저장
      const userRes = await supabaseQuery(`users?email=eq.${encodeURIComponent(cleanEmail)}&select=email,phone`);
      const userRow = (userRes.ok && Array.isArray(userRes.data) && userRes.data[0]) ? userRes.data[0] : null;
      const cleanPhone = ((userRow && userRow.phone) || '').replace(/[^0-9]/g, '');

      if (cleanPhone.length >= 8 && !EXEMPT_TEST_PHONES.includes(cleanPhone)) {
        try {
          const wdRes = await supabaseQuery(`reports?id=eq.${WITHDRAWN_PHONES_ID}&select=raw_data`);
          const prevPhones = (wdRes.ok && Array.isArray(wdRes.data) && Array.isArray(wdRes.data[0]?.raw_data?.phones))
            ? wdRes.data[0].raw_data.phones
            : [];
          if (!prevPhones.includes(cleanPhone)) {
            const nextPhones = [...prevPhones, cleanPhone];
            await supabaseQuery('reports', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates,return=representation',
              body: JSON.stringify({
                id: WITHDRAWN_PHONES_ID,
                hospital_name: '__SYSTEM__',
                patient_name: '__SYSTEM_WITHDRAWN_PHONES__',
                next_visit_date: '',
                raw_data: { phones: nextPhones, updatedAt: nowIso },
                created_at: nowIso
              })
            });
          }
        } catch (wdErr) {
          console.warn('[Auth Withdraw] 탈퇴 전화번호 기록 예외:', wdErr);
        }
      }

      // 2) 등록된 정기결제 스케줄 즉시 삭제
      try {
        const schedRes = await supabaseQuery(`reports?id=eq.${BILLING_SCHEDULES_ID}&select=raw_data`);
        if (schedRes.ok && Array.isArray(schedRes.data) && schedRes.data[0]?.raw_data) {
          const schedules = { ...schedRes.data[0].raw_data };
          if (schedules[cleanEmail]) {
            delete schedules[cleanEmail];
            await supabaseQuery('reports', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates,return=representation',
              body: JSON.stringify({
                id: BILLING_SCHEDULES_ID,
                hospital_name: '__SYSTEM__',
                patient_name: '__SYSTEM_BILLING_SCHEDULES__',
                next_visit_date: '',
                raw_data: schedules,
                created_at: nowIso
              })
            });
          }
        }
      } catch (schedErr) {
        console.warn('[Auth Withdraw] 결제 스케줄 삭제 예외:', schedErr);
      }

      // 3) Supabase users 테이블에서 계정 영구 삭제
      const delRes = await supabaseQuery(`users?email=eq.${encodeURIComponent(cleanEmail)}`, {
        method: 'DELETE'
      });
      if (!delRes.ok) {
        res.status(500).json({ error: '계정 삭제에 실패했습니다.', details: delRes });
        return;
      }

      delete global._usersCache[cleanEmail];
      res.status(200).json({ success: true });
      return;
    } catch (err) {
      res.status(500).json({ error: err.message || '회원 탈퇴 처리 중 오류가 발생했습니다.' });
      return;
    }
  }

  // 4. 프로필 조회 (GET /api/auth?email=...) 및 전체 초기화 (GET /api/auth?action=reset_all)
  if (req.method === 'GET') {
    if (action === 'reset_all') {
      global._usersCache = {};
      res.status(200).json({ success: true, message: '서버의 모든 회원 계정 캐시가 초기화되었습니다.' });
      return;
    }

    const email = (req.query.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email parameter required' });
      return;
    }

    try {
      const dbRes = await supabaseQuery(`users?email=eq.${encodeURIComponent(email)}&select=*`);
      if (dbRes.ok && Array.isArray(dbRes.data) && dbRes.data.length > 0) {
        const row = dbRes.data[0];
        const user = {
          email: row.email,
          password: row.password,
          doctorName: row.doctor_name || '원장',
          hospitalName: row.hospital_name || '',
          phone: row.phone || '',
          plan: row.plan || 'Pro',
          naverReviewUrl: row.naver_review_url || '',
          logoUrl: row.logo_url || '',
          joinedAt: row.created_at
        };
        global._usersCache[email] = user;
        res.status(200).json({ success: true, user });
        return;
      }
    } catch (e) { }

    if (global._usersCache[email]) {
      res.status(200).json({ success: true, user: global._usersCache[email] });
      return;
    }

    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.status(405).json({ error: 'Method Not Allowed' });
};

