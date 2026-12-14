import { supabase } from '@/integrations/supabase/client';
import { normalizeCustomLocation, toEventDateValue } from '@/utils/eventBookingDetails';

// Sent only when the client names their own venue, so listed-location bookings never depend on the custom_location column.
const clientVenue = (data: any) => {
  const custom_location = normalizeCustomLocation(data.location, data.customLocation);
  return custom_location ? { custom_location } : {};
};

// Kenyan Experiences Service
export const kenyanExperiencesService = {
  async create(data: any) {
    const row = {
      parent_leader: data.parentLeader,
      participants: data.participants,
      circuit: data.circuit,
      preferred_dates: data.preferredDates,
      transport: data.transport || false,
      special_medical_needs: data.specialMedicalNeeds || null,
      email: data.email,
      phone: data.phone,
      consent_given: data.consent,
    };

    const { error } = await supabase
      .from('kenyan_experiences_registrations' as any)
      .insert([row] as any);

    // IMPORTANT: anonymous users do not have SELECT access, so we must not request
    // returned rows here (no .select(), no .single()).
    if (error) throw error;
    return row;
  },

  async getAll(filters?: { status?: string }) {
    let query = supabase
      .from('kenyan_experiences_registrations' as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getById(id: string) {
    const { data, error } = await supabase
      .from('kenyan_experiences_registrations' as any)
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, updates: any) {
    const { data, error } = await supabase
      .from('kenyan_experiences_registrations' as any)
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// Homeschooling Service
export const homeschoolingService = {
  async create(data: any) {
    const row = {
      parent_name: data.parentName,
      children: data.children,
      package: data.package,
      focus: [],
      transport: data.transport || false,
      meal: data.meal || false,
      allergies: data.allergies || null,
      email: data.email,
      phone: data.phone,
      consent_given: data.consent,
    };

    const { error } = await supabase
      .from('homeschooling_registrations' as any)
      .insert([row] as any);

    // IMPORTANT: avoid .select() for anon submissions (RLS blocks SELECT)
    if (error) throw error;
    return row;
  },

  async getAll(filters?: { status?: string }) {
    let query = supabase
      .from('homeschooling_registrations' as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getById(id: string) {
    const { data, error } = await supabase
      .from('homeschooling_registrations' as any)
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, updates: any) {
    const { data, error } = await supabase
      .from('homeschooling_registrations' as any)
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// School Experience Service
export const schoolExperienceService = {
  async create(data: any) {
    const row = {
      school_name: data.schoolName,
      number_of_kids: data.numberOfKids,
      number_of_adults: data.numberOfAdults,
      age_ranges: data.ageRanges,
      package: data.package,
      preferred_dates: data.preferredDates,
      location: data.location,
      number_of_students: data.numberOfStudents,
      number_of_teachers: data.numberOfTeachers,
      transport: data.transport || false,
      catering: data.catering || false,
      special_needs: data.specialNeeds || null,
      email: data.email,
      phone: data.phone,
      consent_given: data.consent,
    };

    const { error } = await supabase
      .from('school_experience_registrations' as any)
      .insert([row] as any);

    // IMPORTANT: avoid .select() for anon submissions (RLS blocks SELECT)
    if (error) throw error;
    return row;
  },

  async getAll(filters?: { status?: string }) {
    let query = supabase
      .from('school_experience_registrations' as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getById(id: string) {
    const { data, error } = await supabase
      .from('school_experience_registrations' as any)
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, updates: any) {
    const { data, error } = await supabase
      .from('school_experience_registrations' as any)
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// Team Building Service
const LEGACY_TEAM_LOCATIONS = ['karura-gate-f', 'karura-gate-a', 'tigoni', 'ngong'];
// The booking table has not received the Team Building update yet (missing column or old allowed values).
const isOldTeamBuildingTable = (error: any) =>
  ['PGRST204', '42703', '23502', '23514'].includes(String(error?.code || ''));

export const TB_DATE_LOCKED = 'TB_DATE_LOCKED';
export const TB_DATE_LOCKED_MESSAGE =
  'This date has just become unavailable at this venue. Please choose another date.';

export const teamBuildingService = {
  /**
   * Saves a public booking as an unpaid enquiry. The id is created in the browser because anonymous
   * visitors cannot read rows back; only the payment function or staff can make a booking paid.
   */
  async create(data: any) {
    const groupSize = Number(data.groupSize) || 0;
    const children = Math.min(groupSize, Math.max(0, Number(data.childrenNumber) || 0));
    const shared = {
      adults_number: String(groupSize - children),
      children_number: String(children),
      event_date: toEventDateValue(data.eventDate),
      decor: data.decor || false,
      catering: data.catering || false,
      email: data.email,
      phone: data.phone,
      consent_given: data.consent,
    };
    const row = {
      ...(data.id ? { id: data.id } : {}),
      ...shared,
      organisation: data.organisation,
      contact_person: data.contactPerson,
      group_size: groupSize,
      age_range: data.ageRange || null,
      package: data.package || null,
      included_addon: data.includedAddOn || null,
      format: data.format,
      programme: data.programme,
      team_change_note: data.teamChangeNote,
      location: data.location,
      ...clientVenue(data),
      venue: data.venueLabel || null,
      extras: data.extras || [],
      estimated_total: data.estimatedTotal ?? null,
      quote_number: data.quoteNumber || null,
      qr_code: data.qrCode || null,
      status: 'enquiry',
      payment_status: 'unpaid',
    };

    const { error } = await supabase
      .from('team_building_registrations' as any)
      .insert([row] as any);

    // IMPORTANT: avoid .select() for anon submissions (RLS blocks SELECT)
    if (!error) return { ...row, legacy: false };

    if (String(error.message || '').includes(TB_DATE_LOCKED)) {
      throw Object.assign(new Error(TB_DATE_LOCKED_MESSAGE), { code: TB_DATE_LOCKED });
    }
    if (!isOldTeamBuildingTable(error)) throw error;

    // Before the package update is applied to the booking table, keep every other detail and leave the
    // package to the quotation email; without a saved package the booking cannot be paid online.
    const { package: _package, included_addon: _addOn, ...withoutPackage } = row;
    const { error: packageError } = await supabase
      .from('team_building_registrations' as any)
      .insert([withoutPackage] as any);
    if (!packageError) return { ...row, legacy: true };
    if (String(packageError.message || '').includes(TB_DATE_LOCKED)) {
      throw Object.assign(new Error(TB_DATE_LOCKED_MESSAGE), { code: TB_DATE_LOCKED });
    }

    // Until the database update is applied, keep the enquiry in the old shape so no booking is lost.
    // The new details still reach the client and staff through the confirmation email.
    const listed = LEGACY_TEAM_LOCATIONS.includes(data.location);
    const legacyRow = {
      ...shared,
      occasion: 'corporate',
      package: 'family-corporate',
      age_range: data.ageRange || '18+',
      location: listed ? data.location : 'other',
      ...(listed ? {} : { custom_location: String(data.customLocation || data.venueLabel || 'Client venue').slice(0, 200) }),
    };
    const { error: legacyError } = await supabase
      .from('team_building_registrations' as any)
      .insert([legacyRow] as any);
    if (legacyError) throw legacyError;
    return { ...row, legacy: true };
  },

  async getAll(filters?: { status?: string }) {
    let query = supabase
      .from('team_building_registrations' as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getById(id: string) {
    const { data, error } = await supabase
      .from('team_building_registrations' as any)
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, updates: any) {
    const { data, error } = await supabase
      .from('team_building_registrations' as any)
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// Parties Service
const LEGACY_PARTY_LOCATIONS = ['karura-f', 'tigoni'];
// The booking table has not received the Parties update yet (missing column or old allowed values).
const isOldPartiesTable = (error: any) =>
  ['PGRST204', '42703', '23502', '23514'].includes(String(error?.code || ''));

export const PARTY_SLOT_UNAVAILABLE = 'PARTY_SLOT_UNAVAILABLE';
export const PARTY_SLOT_UNAVAILABLE_MESSAGE =
  'This time has just become unavailable at this venue. Please choose another time or date.';

export const partiesService = {
  /**
   * Saves a public booking as an unpaid enquiry. The id is created in the browser because anonymous
   * visitors cannot read rows back; only the payment function or staff can make a booking paid.
   */
  async create(data: any) {
    const extras: string[] = Array.isArray(data.extras) ? data.extras : [];
    const childrenCount = Number(data.childrenCount) || 0;
    const adultsBilled = Math.max(0, Number(data.adultsBilled) || 0);
    // New bookings store Age Turning; the band snapshot keeps staff views and exports stable if CMS cut-offs change later.
    const children = (data.children || []).map((child: any, index: number) => ({
      childName: child.childName,
      ageTurning: child.ageTurning,
      ...(index === 0 ? { ageBand: data.ageBand || null, ageBandLabel: data.ageBandLabel || '' } : {}),
      specialNeeds: child.specialNeeds || '',
    }));
    const shared = {
      occasion: data.occasion || 'birthday',
      parent_name: data.parentName,
      children,
      guests_number: String(childrenCount + adultsBilled),
      event_date: toEventDateValue(data.eventDate),
      decor: extras.includes('decor'),
      catering: extras.includes('catering'),
      photography: extras.includes('photography'),
      activities: false,
      email: data.email,
      phone: data.phone,
      consent_given: data.consent,
    };
    const row = {
      ...(data.id ? { id: data.id } : {}),
      ...shared,
      package: data.packageType,
      package_type: data.packageType,
      children_count: childrenCount,
      adults_billed: adultsBilled,
      extras,
      start_time: data.startTime,
      end_time: data.endTime,
      location: data.location,
      ...clientVenue(data),
      venue: data.venueLabel || null,
      estimated_total: data.estimatedTotal ?? null,
      quote_number: data.quoteNumber || null,
      qr_code: data.qrCode || null,
      status: 'enquiry',
      payment_status: 'unpaid',
    };

    const { error } = await supabase
      .from('parties_registrations' as any)
      .insert([row] as any);

    // IMPORTANT: avoid .select() for anon submissions (RLS blocks SELECT)
    if (!error) return { ...row, legacy: false };

    if (/PARTY_(SLOT_TAKEN|DAY_FULL)/.test(String(error.message || ''))) {
      throw Object.assign(new Error(PARTY_SLOT_UNAVAILABLE_MESSAGE), { code: PARTY_SLOT_UNAVAILABLE });
    }
    if (!isOldPartiesTable(error)) throw error;

    // Until the database update is applied, keep the enquiry in the old shape so no booking is lost.
    // The new details still reach the client and staff through the confirmation email.
    const listed = LEGACY_PARTY_LOCATIONS.includes(data.location);
    const legacyRow = {
      ...shared,
      package_type: 'half-day',
      location: listed ? data.location : 'other',
      ...(listed ? {} : { custom_location: String(data.customLocation || data.venueLabel || 'Client venue').slice(0, 200) }),
    };
    const { error: legacyError } = await supabase
      .from('parties_registrations' as any)
      .insert([legacyRow] as any);
    if (legacyError) throw legacyError;
    return { ...row, legacy: true };
  },

  async getAll(filters?: { status?: string }) {
    let query = supabase
      .from('parties_registrations' as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getById(id: string) {
    const { data, error } = await supabase
      .from('parties_registrations' as any)
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, updates: any) {
    const { data, error } = await supabase
      .from('parties_registrations' as any)
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};
