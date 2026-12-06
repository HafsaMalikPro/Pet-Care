import { permissionsForRoles, ROLE_DEFINITIONS } from '../../src/common/authz/permissions';
import { decryptSecret, encryptSecret, newTotpSecret, totp, verifyTotp } from '../../src/modules/auth/totp';
import { detectMime } from '../../src/infrastructure/storage/file-signature';
import { computeLifeStage } from '../../src/modules/pets/life-stage';

describe('RBAC catalog', () => {
  it('receptionists cannot read clinical records or prescribe', () => {
    const p = permissionsForRoles(['RECEPTIONIST']);
    expect(p.has('clinic:appointments.manage')).toBe(true);
    expect(p.has('clinic:clinical.read')).toBe(false);
    expect(p.has('clinic:prescriptions.write')).toBe(false);
  });
  it('lab technicians only process lab work', () => {
    expect([...permissionsForRoles(['LAB_TECHNICIAN'])].sort()).toEqual(['clinic:lab.process', 'clinic:patients.view']);
  });
  it('multiple roles are unioned; platform admins cannot manage admins', () => {
    const p = permissionsForRoles(['CLINIC_ADMIN', 'VETERINARIAN']);
    expect(p.has('clinic:staff.manage') && p.has('clinic:clinical.sign')).toBe(true);
    expect(ROLE_DEFINITIONS.PLATFORM_ADMIN.permissions).not.toContain('platform:admins.manage');
    expect(ROLE_DEFINITIONS.SUPER_ADMIN.permissions).toContain('platform:admins.manage');
  });
});

describe('TOTP MFA', () => {
  it('verifies current codes and rejects others', () => {
    const s = newTotpSecret();
    expect(verifyTotp(s, totp(s))).toBe(true);
    expect(verifyTotp(s, '000000') && totp(s) !== '000000').toBe(false);
    expect(verifyTotp(s, 'abc')).toBe(false);
  });
  it('matches the RFC 6238 SHA-1 test vector', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    expect(totp(secret, 59_000)).toBe('287082');
  });
  it('encrypts secrets at rest', () => {
    // Unit tests do not load .env: provide key material (the code refuses to encrypt without it, SEC-21).
    const prev = process.env.DATA_ENCRYPTION_KEY;
    process.env.DATA_ENCRYPTION_KEY = 'unit-test-key-0123456789abcdef-0123456789';
    try {
      const blob = encryptSecret('JBSWY3DPEHPK3PXP');
      expect(blob).not.toContain('JBSWY3DP');
      expect(blob.startsWith('v2.')).toBe(true);
      expect(decryptSecret(blob)).toBe('JBSWY3DPEHPK3PXP');
    } finally {
      if (prev === undefined) delete process.env.DATA_ENCRYPTION_KEY; else process.env.DATA_ENCRYPTION_KEY = prev;
    }
  });
});

describe('file signature verification', () => {
  it('detects real types by magic bytes', () => {
    expect(detectMime(Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj'))).toBe('application/pdf');
    expect(detectMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe('image/png');
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(detectMime(Buffer.from('MZ\x90\x00 this is an exe....'))).toBeNull();
  });
});

describe('life-stage engine', () => {
  const defs = [
    { stage: 'JUVENILE', label: 'Kitten', minAgeMonths: 0, maxAgeMonths: 12, description: '', careFocus: [], source: 'AAHA/AAFP' },
    { stage: 'YOUNG_ADULT', label: 'Young adult', minAgeMonths: 12, maxAgeMonths: 84, description: '', careFocus: [], source: 'AAHA/AAFP' },
    { stage: 'SENIOR', label: 'Senior', minAgeMonths: 132, maxAgeMonths: null, description: '', careFocus: [], source: 'AAHA/AAFP' },
  ];
  it('selects by age; returns null when age is unknown or uncovered', () => {
    expect(computeLifeStage(defs, null, 6)?.label).toBe('Kitten');
    expect(computeLifeStage(defs, null, 30)?.label).toBe('Young adult');
    expect(computeLifeStage(defs, null, 200)?.label).toBe('Senior');
    expect(computeLifeStage(defs, null, 100)).toBeNull();
    expect(computeLifeStage(defs, null, null)).toBeNull();
  });
});
