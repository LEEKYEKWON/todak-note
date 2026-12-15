// 레거시 전역 오염 키 자동 정리
if (typeof localStorage !== 'undefined' && localStorage.getItem('todak_kakao_delay')) {
  try { localStorage.removeItem('todak_kakao_delay'); } catch (e) { }
}

// 토닥토닥노트 데이터 계층 통일 모듈 (Supabase Direct SDK)
const SUPABASE_URL = 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';

const TodakDB = {
  TEST_ACCOUNT_EMAILS: ['toss-test@todak.com', 'hayabusak@hotmail.com', 'hayabusak@naver.com'],
  EXEMPT_TEST_PHONES: ['01093442378'],

  // 🌟 전역 얼리버드 설정 조회 및 사용자별 얼리버드 혜택 자격 판별
  async getEarlyBirdConfig() {
    try {
      const res = await fetch(`/api/auth?action=earlybird_config&_t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.config) return data.config;
      }
    } catch (e) { }
    return { earlyBirdActive: true, earlyBirdLimit: 50, paidCount: 0, remainingSlots: 50, closedAt: null };
  },

  // ⏳ 7일 무료체험 상태 및 만료 여부 계산 (테스트 계정 3곳 및 카드 등록 병원은 제외)
  getTrialStatus(user) {
    if (!user) return { exempt: true, isExpired: false, isTrial: false, daysLeft: 0 };
    const cleanEmail = (user.email || '').trim().toLowerCase();
    if (this.TEST_ACCOUNT_EMAILS.includes(cleanEmail) || Boolean(user.billingKey)) {
      return { exempt: true, isExpired: false, isTrial: false, daysLeft: 0 };
    }
    if (!user.joinedAt) {
      return { exempt: false, isExpired: false, isTrial: true, daysLeft: 7 };
    }
    const joinedMs = new Date(user.joinedAt).getTime();
    if (isNaN(joinedMs)) {
      return { exempt: false, isExpired: false, isTrial: true, daysLeft: 7 };
    }
    const trialMs = 7 * 24 * 60 * 60 * 1000;
    const remainingMs = (joinedMs + trialMs) - Date.now();
    if (remainingMs <= 0) {
      return { exempt: false, isExpired: true, isTrial: false, daysLeft: 0 };
    }
    const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
    return { exempt: false, isExpired: false, isTrial: true, daysLeft };
  },

  // 🔒 7일 무료체험 만료 시 서비스 잠금 모달 오버레이 강제 표시
  enforceTrialLock(user, ebConfig) {
    if (typeof document === 'undefined' || !user) return;
    const currentPath = (window.location && window.location.pathname || '').toLowerCase();
    if (currentPath.includes('settings.html') || currentPath.includes('login.html') || currentPath.includes('signup.html')) {
      return;
    }

    const existing = document.getElementById('todakTrialExpiredOverlay');
    const status = this.getTrialStatus(user);
    if (!status.isExpired) {
      if (existing) existing.remove();
      return;
    }

    if (existing) return;

    const isEarlyBirdOpen = !ebConfig || ebConfig.earlyBirdActive !== false;
    const remainSlots = ebConfig && typeof ebConfig.remainingSlots === 'number' ? ebConfig.remainingSlots : 50;
    const ebNoticeHtml = isEarlyBirdOpen && remainSlots > 0
      ? `<div style="background: rgba(254, 229, 0, 0.14); border: 1.5px solid rgba(250, 204, 21, 0.45); color: #fef08a; padding: 10px 14px; border-radius: 12px; font-size: 13px; font-weight: 800; margin-bottom: 22px;">🔥 선착순 50명 얼리버드 평생 특가 · 잔여 ${remainSlots}자리 남음</div>`
      : '';

    const overlay = document.createElement('div');
    overlay.id = 'todakTrialExpiredOverlay';
    overlay.style.cssText = 'position: fixed; inset: 0; z-index: 999999; background: rgba(7, 10, 19, 0.92); backdrop-filter: blur(10px); display: flex; align-items: center; justify-content: center; padding: 20px;';
    overlay.innerHTML = `
      <div style="background: #111827; border: 1.5px solid rgba(56, 189, 248, 0.35); border-radius: 22px; max-width: 440px; width: 100%; padding: 36px 30px; text-align: center; box-shadow: 0 25px 60px rgba(0,0,0,0.75); color: #f8fafc; font-family: 'Pretendard', sans-serif;">
        <div style="width: 60px; height: 60px; margin: 0 auto 18px; border-radius: 18px; background: rgba(245, 158, 11, 0.18); border: 1.5px solid rgba(245, 158, 11, 0.45); display: flex; align-items: center; justify-content: center; font-size: 28px;">⏰</div>
        <h2 style="font-size: 21px; font-weight: 900; margin-bottom: 10px; color: #ffffff;">7일 무료체험 기간이 종료되었습니다</h2>
        <p style="font-size: 14px; color: #cbd5e1; line-height: 1.65; margin-bottom: 20px;">
          원장님 병원의 모든 진료 기록과 설정은 안전하게 보관되어 있습니다.<br>
          계속해서 AI 요약 및 알림톡 서비스를 이용하시려면 정기결제 카드를 등록해 주세요.
        </p>
        ${ebNoticeHtml}
        <button type="button" onclick="window.location.href='settings.html'"
          style="width: 100%; padding: 15px; border: none; border-radius: 12px; background: linear-gradient(135deg, #0284c7 0%, #38bdf8 100%); color: #ffffff; font-size: 15.5px; font-weight: 900; cursor: pointer; box-shadow: 0 6px 20px rgba(2, 132, 199, 0.4);">
          💳 결제 카드 등록하고 바로 재개하기
        </button>
        <div style="margin-top: 16px;">
          <a href="#" onclick="localStorage.removeItem('todak_current_user'); window.location.href='login.html'; return false;"
            style="font-size: 12.5px; color: #94a3b8; text-decoration: underline;">
            다른 계정으로 로그인 / 로그아웃
          </a>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  },

  resolveIsEarlyBird(joinedAt, config) {
    if (!config || config.earlyBirdActive !== false) return true;
    if (config.closedAt && joinedAt) {
      return new Date(joinedAt) < new Date(config.closedAt);
    }
    return false;
  },

  // 1. 회원가입
  async signUp({ email, password, doctorName, hospitalName, phone, plan }) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');

    // 🛡️ 방어 ①: 동일 병원 전화번호 중복 가입(체리피커 무료체험 반복) 차단 (현재 회원 + 탈퇴 이력 포함)
    if (cleanPhone.length >= 8 && !this.EXEMPT_TEST_PHONES.includes(cleanPhone)) {
      try {
        const phoneCheckRes = await fetch(`${SUPABASE_URL}/rest/v1/users?select=email,phone`, {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`
          }
        });
        if (phoneCheckRes.ok) {
          const allUsers = await phoneCheckRes.json();
          if (Array.isArray(allUsers)) {
            const dup = allUsers.find(u => (u.phone || '').replace(/[^0-9]/g, '') === cleanPhone);
            if (dup) {
              throw new Error('이미 무료체험 또는 가입 이력이 있는 병원 전화번호입니다.\n기존 계정으로 로그인하시거나 고객센터로 문의해 주세요.');
            }
          }
        }
        const wdCheckRes = await fetch(`${SUPABASE_URL}/rest/v1/reports?id=eq.system_withdrawn_phones&select=raw_data`, {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`
          }
        });
        if (wdCheckRes.ok) {
          const wdRows = await wdCheckRes.json();
          const wdPhones = (Array.isArray(wdRows) && Array.isArray(wdRows[0]?.raw_data?.phones))
            ? wdRows[0].raw_data.phones
            : [];
          if (wdPhones.includes(cleanPhone)) {
            throw new Error('이미 무료체험 또는 가입 이력이 있는 병원 전화번호입니다.\n재가입이 필요하신 경우 고객센터로 문의해 주세요.');
          }
        }
      } catch (dupErr) {
        if (dupErr.message && dupErr.message.includes('이미 무료체험')) {
          throw dupErr;
        }
      }
    }

    const res = await fetch(`${SUPABASE_URL}/rest/v1/users`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify({
        email: cleanEmail,
        password: password,
        doctor_name: doctorName.trim(),
        hospital_name: hospitalName.trim(),
        phone: (phone || '').trim(),
        plan: plan || 'Pro',
        updated_at: new Date().toISOString()
      })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (res.status === 409 || err.code === '23505') {
        throw new Error('이미 등록된 이메일 주소입니다. 로그인해 주세요.');
      }
      throw new Error(err.message || `회원가입 실패 (${res.status})`);
    }

    const data = await res.json();
    const user = Array.isArray(data) ? data[0] : data;
    const normalized = this.normalizeUser(user);
    const ebConfig = await this.getEarlyBirdConfig();
    normalized.isEarlyBird = this.resolveIsEarlyBird(normalized.joinedAt || new Date().toISOString(), ebConfig);
    return normalized;
  },

  // 2. 로그인 (대표원장 마스터 비번 또는 진료실별 전용 접속 PIN 대조)
  async signIn({ email, password }) {
    const cleanEmail = email.trim().toLowerCase();

    // 🌟 토스페이먼츠 심사관 전용 테스트 계정 100% 무조건 보장 (네트워크 장애 대비 2중 안전망)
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
        role: 'owner',
        clinicRooms: [{ id: 'room-1', roomName: '1진료실', doctorName: '심사관 (테스트)', isMain: true }]
      };
      localStorage.setItem('todak_selected_room', JSON.stringify(tossUser.clinicRooms[0]));
      localStorage.setItem('todak_current_user', JSON.stringify(tossUser));
      return tossUser;
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(cleanEmail)}&select=*`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`
      }
    });

    if (!res.ok) {
      throw new Error(`서버 통신 실패 (${res.status})`);
    }

    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('등록되지 않은 이메일 주소입니다. 회원가입을 먼저 진행해 주세요.');
    }

    const row = list[0];
    const normalized = this.normalizeUser(row);
    const ebConfig = await this.getEarlyBirdConfig();
    normalized.isEarlyBird = this.resolveIsEarlyBird(normalized.joinedAt, ebConfig);
    const rooms = normalized.clinicRooms || [];

    // 1) 대표원장 마스터 비밀번호 대조
    if (row.password === password) {
      normalized.isMaster = true;
      normalized.role = 'owner';
      // 메인 방 자동 지정
      const mainRoom = rooms.find(r => r.isMain) || rooms[0];
      if (mainRoom) {
        localStorage.setItem('todak_selected_room', JSON.stringify(mainRoom));
      }
      return normalized;
    }

    // 2) 진료실별 전용 접속 비밀번호(PIN) 대조 (부원장 로그인)
    const matchedRoom = rooms.find(r => r.pin && String(r.pin).trim() === String(password).trim());
    if (matchedRoom) {
      normalized.isMaster = false;
      normalized.role = 'doctor';
      normalized.selectedRoom = matchedRoom;
      // 🌟 보안 핵심: 부원장 PC 세션에는 대표원장의 마스터 비밀번호를 절대 보관하지 않음!
      delete normalized.password;
      // 해당 부원장 진료실로 자동 고정 세팅
      localStorage.setItem('todak_selected_room', JSON.stringify(matchedRoom));
      return normalized;
    }

    throw new Error('비밀번호 또는 진료실 전용 접속 코드가 일치하지 않습니다.');
  },

  // 3. 현재 로그인된 사용자 최신 프로필 DB에서 불러오기 (날짜 도래 시 자동 전환 검사 포함)
  async getCurrentUserProfile() {
    const userStr = localStorage.getItem('todak_current_user');
    if (!userStr) return null;
    let localUser = null;
    try { localUser = JSON.parse(userStr); } catch (e) { return null; }
    if (!localUser || !localUser.email) return localUser;

    try {
      const cleanEmail = localUser.email.trim().toLowerCase();
      const res = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(cleanEmail)}&select=*`, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        }
      });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          let fresh = this.normalizeUser(list[0]);
          const ebConfig = await this.getEarlyBirdConfig();
          fresh.isEarlyBird = this.resolveIsEarlyBird(fresh.joinedAt, ebConfig);

          // 🌟 [자동 전환 엔진] 만약 오늘 날짜가 전환 예정일(pending_date)에 도달했거나 지났다면 자동으로 기본형으로 영구 전환
          fresh = await this.checkAndExecuteAutoTransition(fresh);
          if (fresh && fresh.isEarlyBird === undefined) {
            fresh.isEarlyBird = this.resolveIsEarlyBird(fresh.joinedAt, ebConfig);
          }

          // 🌟 세션 상태 완벽 보존 (부원장 로그인 상태 유지 & 마스터 비번 은닉)
          if (localUser.isMaster === false) {
            fresh.isMaster = false;
            fresh.role = 'doctor';
            const matchedRoom = (fresh.clinicRooms || []).find(r => r.id === localUser.selectedRoom?.id) || localUser.selectedRoom;
            fresh.selectedRoom = matchedRoom;
            delete fresh.password;
          } else {
            fresh.isMaster = true;
            fresh.role = 'owner';
          }

          localStorage.setItem('todak_current_user', JSON.stringify(fresh));
          return fresh;
        }
      }
    } catch (e) {
      console.warn('DB 프로필 갱신 실패, 로컬 사용:', e);
    }
    return localUser;
  },

  // 🌟 결제일 도래 시 자동 전환 실행 엔진 (12월 1일이 되면 자동으로 Standard로 영구 전환)
  async checkAndExecuteAutoTransition(user) {
    if (!user || !user.email || !user.pendingPlan || !user.pendingDate) {
      return user;
    }

    // 날짜 파싱 (예: "2026-12-01" 또는 "12월 1일")
    let targetYear = new Date().getFullYear();
    let targetMonth = null;
    let targetDay = null;

    if (user.pendingDate.includes('-')) {
      const parts = user.pendingDate.split('-');
      targetYear = parseInt(parts[0], 10);
      targetMonth = parseInt(parts[1], 10) - 1;
      targetDay = parseInt(parts[2], 10);
    } else if (user.pendingDate.includes('월')) {
      const mMatch = user.pendingDate.match(/(\d+)월\s*(\d+)일/);
      if (mMatch) {
        targetMonth = parseInt(mMatch[1], 10) - 1;
        targetDay = parseInt(mMatch[2], 10);
      }
    }

    if (targetMonth !== null && targetDay !== null) {
      const targetDate = new Date(targetYear, targetMonth, targetDay, 0, 0, 0);
      const now = new Date();

      // 오늘 날짜가 예약일을 지났거나 도래한 경우 실제 전환 DB 반영
      if (now >= targetDate) {
        console.log(`[AutoTransition] 전환 예정일(${user.pendingDate}) 도래 -> ${user.pendingPlan} 플랜으로 자동 전환 실행`);
        const switched = await this.updateProfile({
          email: user.email,
          plan: user.pendingPlan,
          pendingPlan: null,
          pendingDate: null
        });
        return switched;
      }
    }

    return user;
  },

  // 4. 프로필 정보 영구 수정 (정식 DB 컬럼: plan, pending_plan, pending_date, clinic_rooms, billing_key 정석 연동)
  async updateProfile({ email, hospitalName, doctorName, phone, naverReviewUrl, logoUrl, plan, pendingPlan, pendingDate, clinicRooms, billingKey }) {
    if (!email) {
      const userStr = localStorage.getItem('todak_current_user');
      if (userStr) {
        try { email = JSON.parse(userStr).email; } catch (e) { }
      }
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    const updateBody = {
      updated_at: new Date().toISOString()
    };
    if (hospitalName !== undefined) updateBody.hospital_name = hospitalName.trim();
    if (doctorName !== undefined) updateBody.doctor_name = doctorName.trim();
    if (phone !== undefined) updateBody.phone = phone.trim();
    if (naverReviewUrl !== undefined) updateBody.naver_review_url = naverReviewUrl.trim();
    if (logoUrl !== undefined) updateBody.logo_url = logoUrl;
    if (plan !== undefined) updateBody.plan = plan;

    // Supabase 정식 컬럼에 정확하게 반영 (null 전달 시 null로 DB 업데이트)
    if (pendingPlan !== undefined) updateBody.pending_plan = pendingPlan;
    if (pendingDate !== undefined) updateBody.pending_date = pendingDate;
    if (clinicRooms !== undefined) updateBody.clinic_rooms = clinicRooms;
    if (billingKey !== undefined) updateBody.billing_key = billingKey;

    const res = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(cleanEmail)}`, {
      method: 'PATCH',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(updateBody)
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `프로필 저장 실패 (${res.status})`);
    }

    const data = await res.json();
    const updated = Array.isArray(data) && data.length > 0 ? data[0] : updateBody;

    const normalized = this.normalizeUser({
      ...updated,
      email: cleanEmail
    });

    // 브라우저 세션 동기화 (기존 세션 권한 보존)
    const existingStr = localStorage.getItem('todak_current_user');
    if (existingStr) {
      try {
        const existing = JSON.parse(existingStr);
        if (existing.isMaster === false) {
          normalized.isMaster = false;
          normalized.role = 'doctor';
          normalized.selectedRoom = existing.selectedRoom;
          delete normalized.password;
        }
      } catch (e) { }
    }

    localStorage.setItem('todak_current_user', JSON.stringify(normalized));
    return normalized;
  },

  // 5. 플랜 업그레이드 / 전환 (Supabase DB 직접 반영)
  async updatePlan(email, newPlan, pendingPlan = null, pendingDate = null) {
    if (!email) {
      const userStr = localStorage.getItem('todak_current_user');
      if (userStr) {
        try { email = JSON.parse(userStr).email; } catch (e) { }
      }
    }
    return await this.updateProfile({ email, plan: newPlan, pendingPlan, pendingDate });
  },

  // 🏥 6. 다인 진료실(Multi-Doctor) 슬롯 관리 CRUD
  // 6-1. 진료실 슬롯 추가 (진료실 전용 접속 PIN 설정 지원)
  async addClinicRoom(email, { roomName, doctorName, pin }) {
    const user = await this.getCurrentUserProfile();
    const rooms = Array.isArray(user?.clinicRooms) ? [...user.clinicRooms] : [];

    // 자동 기본 방 이름 부여 (예: "2진료실")
    const nextRoomNum = rooms.length + 1;
    const finalRoomName = (roomName || `${nextRoomNum}진료실`).trim();
    const finalDocName = (doctorName || '부원장').trim();
    const finalPin = (pin || '').trim();

    const newRoom = {
      id: 'room_' + Date.now(),
      roomName: finalRoomName,
      doctorName: finalDocName,
      pin: finalPin, // 진료실 전용 접속 비밀번호
      isMain: rooms.length === 0, // 첫 번째 방이면 메인
      createdAt: new Date().toISOString()
    };

    rooms.push(newRoom);
    const updatedUser = await this.updateProfile({ email: email || user?.email, clinicRooms: rooms });
    return updatedUser.clinicRooms;
  },

  // 6-2. 진료실 슬롯 수정 (원장님 교체 / 방 이름 변경 / 접속 PIN 변경)
  async updateClinicRoom(email, roomId, { roomName, doctorName, pin }) {
    const user = await this.getCurrentUserProfile();
    const rooms = Array.isArray(user?.clinicRooms) ? [...user.clinicRooms] : [];
    const targetIdx = rooms.findIndex(r => r.id === roomId);
    if (targetIdx === -1) {
      throw new Error('해당 진료실을 찾을 수 없습니다.');
    }

    const targetRoom = rooms[targetIdx];
    if (roomName !== undefined) targetRoom.roomName = roomName.trim();
    if (doctorName !== undefined) targetRoom.doctorName = doctorName.trim();
    if (pin !== undefined) targetRoom.pin = pin.trim();
    rooms[targetIdx] = targetRoom;

    // 만약 메인 진료실의 원장명이 변경되었다면 대표 원장명(doctor_name)도 동기화
    const updatePayload = { email: email || user?.email, clinicRooms: rooms };
    if (targetRoom.isMain && doctorName !== undefined) {
      updatePayload.doctorName = doctorName.trim();
    }

    const updatedUser = await this.updateProfile(updatePayload);
    return updatedUser.clinicRooms;
  },

  // 6-3. 진료실 슬롯 삭제
  async deleteClinicRoom(email, roomId) {
    const user = await this.getCurrentUserProfile();
    const rooms = Array.isArray(user?.clinicRooms) ? [...user.clinicRooms] : [];
    const target = rooms.find(r => r.id === roomId);
    if (!target) {
      throw new Error('해당 진료실을 찾을 수 없습니다.');
    }
    if (target.isMain) {
      throw new Error('기본 메인 진료실은 삭제할 수 없습니다.');
    }

    const filtered = rooms.filter(r => r.id !== roomId);
    const updatedUser = await this.updateProfile({ email: email || user?.email, clinicRooms: filtered });
    return updatedUser.clinicRooms;
  },

  // 규격 통일 헬퍼 (DB 컬럼 값 그대로 정규화)
  normalizeUser(row) {
    if (!row) return null;
    const cleanEmail = (row.email || '').trim().toLowerCase();
    const accountDelayKey = cleanEmail ? `todak_kakao_delay_${cleanEmail}` : 'todak_kakao_delay_default';
    const savedDelay = typeof localStorage !== 'undefined' ? localStorage.getItem(accountDelayKey) : null;
    const resolvedDelay = savedDelay ? parseInt(savedDelay, 10) : (row.kakao_delay_minutes || row.kakaoDelayMinutes || 10);
    let rooms = [];
    if (Array.isArray(row.clinic_rooms)) rooms = row.clinic_rooms;
    else if (Array.isArray(row.clinicRooms)) rooms = row.clinicRooms;
    else if (typeof row.clinic_rooms === 'string') {
      try { rooms = JSON.parse(row.clinic_rooms); } catch (e) { }
    }

    // 기본 진료실이 하나도 없으면 1진료실 기본 생성
    if (!rooms || rooms.length === 0) {
      rooms = [{
        id: 'room_1',
        roomName: '1진료실',
        doctorName: row.doctor_name || row.doctorName || '원장',
        isMain: true,
        pin: '',
        createdAt: new Date().toISOString()
      }];
    } else {
      // 각 방에 pin 프로퍼티 보장
      rooms = rooms.map(r => ({
        ...r,
        pin: r.pin || ''
      }));
    }

    return {
      email: row.email,
      doctorName: row.doctor_name || row.doctorName || '원장',
      hospitalName: row.hospital_name || row.hospitalName || '우리병원',
      phone: row.phone || '',
      password: row.password || '',
      plan: row.plan || 'Pro',
      pendingPlan: row.pending_plan || '',
      pendingDate: row.pending_date || '',
      billingKey: row.billing_key || row.billingKey || '',
      billingRegisteredAt: row.billing_registered_at || row.billingRegisteredAt || '',
      naverReviewUrl: row.naver_review_url || row.naverReviewUrl || '',
      logoUrl: row.logo_url || row.logoUrl || '',
      joinedAt: row.created_at || row.joinedAt,
      kakaoDelayMinutes: parseInt(resolvedDelay, 10),
      clinicRooms: rooms
    };
  }
};

if (typeof window !== 'undefined') {
  window.TodakDB = TodakDB;
}

