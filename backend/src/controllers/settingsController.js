const { getOrCreateSettings, invalidateSettings } = require('../utils/settings');
const { logAudit, snapshot } = require('../utils/auditLogger');
const { syncLedgerTypeAmounts } = require('../utils/ledgerTypes');
const { resolveConfig } = require('../utils/weekCycle');
const { destroyImage } = require('../utils/cloudinary');
const { normaliseMaxPerWeek, MAX_PER_WEEK_CEILING } = require('../utils/reminderLog');
const {
  MONEY_LIMIT_CEILING,
  normaliseMoneyLimit,
  normaliseMoneyLimitWeek,
} = require('../utils/reminderLimit');

// The vision and mission statements travel in the public overview, so every
// visitor's page load carries them. That is why they are capped while the
// constitution field — which only ever travels to an admin who asked for
// Settings — is not.
const STATEMENT_MAX = 600;

// GET /api/settings (admin+)
async function getSettings(req, res, next) {
  try {
    const settings = await getOrCreateSettings();
    // `weeklyAmount` on the document is what the cycle opened with; what is asked THIS week (it can have been raised
    // since) rides beside it for the screens that talk about "a week's contribution" without naming a week.
    res.json({ settings: { ...settings.toObject(), weeklyAmountNow: resolveConfig(settings).weeklyAmount } });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/settings (admin+)
async function updateSettings(req, res, next) {
  try {
    const settings = await getOrCreateSettings();
    const before = snapshot(settings);

    const {
      chamaName,
      constitution,
      vision,
      mission,
      logoUrl,
      logoPublicId,
      weeklyTrackingStartDate,
      weeklyAmount,
      chaiAmount,
      cycleStartWeek,
      weekAnchorDate,
      autoSettleFines,
      lateFineEnabled,
      lateFineFromWeek,
      passbookPhoneCheck,
      twoFactorAuthEnabled,
      reminderMaxPerWeek,
      expenseApprovalLimit,
      reminderMoneyLimit,
      reminderMoneyLimitWeek,
    } = req.body || {};
    if (chamaName !== undefined) {
      if (!String(chamaName).trim()) {
        return res.status(400).json({ message: 'Chama name cannot be empty' });
      }
      settings.chamaName = String(chamaName).trim();
    }
    if (constitution !== undefined) settings.constitution = String(constitution);

    // The group's vision and mission, as the members' page prints them. Emptying
    // either box is a real choice rather than a way to lose the statement: a blank
    // one falls back to the wording in the published constitution (Chapter 2), so
    // the page always has something to show.
    if (vision !== undefined) {
      const text = String(vision).trim();
      if (text.length > STATEMENT_MAX) {
        return res.status(400).json({ message: `Keep the vision to ${STATEMENT_MAX} characters or fewer` });
      }
      settings.vision = text;
    }
    if (mission !== undefined) {
      const text = String(mission).trim();
      if (text.length > STATEMENT_MAX) {
        return res.status(400).json({ message: `Keep the mission to ${STATEMENT_MAX} characters or fewer` });
      }
      settings.mission = text;
    }

    // The logo. URL and publicId travel as a pair — storing one without the other
    // would mean holding an image nothing can ever delete again — so a request
    // carrying only one of them is refused rather than half-applied. The settings
    // form always sends both, both-empty included, and that is how a logo is
    // removed.
    if ((logoUrl !== undefined) !== (logoPublicId !== undefined)) {
      return res
        .status(400)
        .json({ message: 'The logo image and its public id have to be saved together' });
    }

    // A replaced or cleared logo takes its Cloudinary asset with it — the same
    // rule a member photo follows. The old publicId is only remembered here and
    // destroyed after a successful save, so a failed save can never leave the
    // group with neither its old logo nor the new one.
    const replacedLogoId =
      logoPublicId !== undefined &&
      settings.logoPublicId &&
      settings.logoPublicId !== String(logoPublicId).trim()
        ? settings.logoPublicId
        : null;

    if (logoPublicId !== undefined) {
      settings.logoUrl = String(logoUrl || '').trim();
      settings.logoPublicId = String(logoPublicId || '').trim();
    }
    // The week-cycle figures — the weekly amount, the tea, the start week and the
    // anchor date — are deliberately *not* settable here.
    //
    // They are governance numbers (constitution §7.1, §7.2) and they are guarded
    // where they belong: PATCH /api/ledger/setup reads the whole sheet before
    // writing any of it, refuses a save that would cut the members' total by a
    // quarter or more until the caller confirms, and audits what it wrote. Accepting
    // the same fields on this endpoint meant one request could renumber every week
    // already on the ledger, silently, with none of that protection — and the
    // settings form does not send them anyway.
    const cycleFields = { weeklyAmount, chaiAmount, cycleStartWeek, weekAnchorDate };
    const posted = Object.entries(cycleFields).find(
      ([, value]) => value !== undefined && value !== null
    );
    if (posted) {
      return res.status(400).json({
        message:
          'Weekly amount, tea, start week and the week anchor are set on Finance → Setup, where a change that would move every balance is confirmed before it is saved.',
        field: posted[0],
      });
    }
    // Whether a payment pays down pending fines before it counts as contribution.
    // Off by default, and deliberately *not* part of the settings form: it changes
    // what the books say about money, so it is set deliberately (super admin, one
    // field), not by whatever a page happens to send.
    if (autoSettleFines !== undefined) {
      if (req.user.role !== 'super_admin') {
        return res
          .status(403)
          .json({ message: 'Only the super admin can change how payments are applied to fines.' });
      }
      if (typeof autoSettleFines !== 'boolean') {
        return res.status(400).json({ message: 'autoSettleFines must be true or false' });
      }
      settings.autoSettleFines = autoSettleFines;
    }
    // The automatic late-contribution fine (§7.5). Super admin only, and for a stronger reason than
    // any switch above: this one charges members money with nobody pressing anything. The amount is
    // not here — it is the "Late contribution" fine type's own, edited under Fine types, so the
    // figure a screen shows and the figure the job charges are the same record.
    if (lateFineEnabled !== undefined) {
      if (req.user.role !== 'super_admin') {
        return res.status(403).json({
          message: 'Only the super admin can switch the automatic late-contribution fine on or off.',
          field: 'lateFineEnabled',
        });
      }
      if (typeof lateFineEnabled !== 'boolean') {
        return res.status(400).json({ message: 'lateFineEnabled must be true or false' });
      }
      settings.lateFineEnabled = lateFineEnabled;
    }
    // The first week it may charge for. Blank is a real answer: "from the first week the cycle
    // scores", i.e. the week after the opening week — which is where the carried-forward balance
    // stops answering for the weeks and the members' own contributions begin.
    if (lateFineFromWeek !== undefined) {
      if (req.user.role !== 'super_admin') {
        return res.status(403).json({
          message: 'Only the super admin can say which week the automatic late-contribution fine starts from.',
          field: 'lateFineFromWeek',
        });
      }
      const text = String(lateFineFromWeek ?? '').trim();
      if (text === '') {
        settings.lateFineFromWeek = null;
      } else {
        const week = Number(text);
        if (!Number.isInteger(week) || week < 1) {
          return res.status(400).json({
            message: 'The first week to fine must be a whole week number, like 93.',
            field: 'lateFineFromWeek',
          });
        }
        settings.lateFineFromWeek = week;
      }
    }
    // Whether a member's passbook asks for his phone number as well as his ID. Super admin only, like
    // the switches around it: it changes what every member has to type to see his own money.
    if (passbookPhoneCheck !== undefined) {
      if (req.user.role !== 'super_admin') {
        return res
          .status(403)
          .json({ message: 'Only the super admin can change what members need to open their passbook.' });
      }
      if (typeof passbookPhoneCheck !== 'boolean') {
        return res.status(400).json({ message: 'passbookPhoneCheck must be true or false' });
      }
      settings.passbookPhoneCheck = passbookPhoneCheck;
    }
    // Two-factor authentication, as a group decision rather than a personal one.
    //
    // Super admin only, like autoSettleFines above and for the same kind of reason: it changes what
    // everybody else has to do to sign in. Off by default, so a deploy carrying this code changes
    // nothing until somebody with the authority decides it should.
    if (twoFactorAuthEnabled !== undefined) {
      if (req.user.role !== 'super_admin') {
        return res.status(403).json({
          message: 'Only the super admin can switch two-factor authentication on or off for the group.',
        });
      }
      if (typeof twoFactorAuthEnabled !== 'boolean') {
        return res.status(400).json({ message: 'twoFactorAuthEnabled must be true or false' });
      }
      settings.twoFactorAuthEnabled = twoFactorAuthEnabled;
    }
    // The spending limit: above it, an expense needs the minute that approved it. A policy figure, so
    // out of range is refused rather than quietly changed; 0 switches it off.
    if (expenseApprovalLimit !== undefined && expenseApprovalLimit !== null && expenseApprovalLimit !== '') {
      const text = String(expenseApprovalLimit).trim().replace(/^ksh/i, '').replace(/[\s,\u00a0]/g, '');
      const value = Number(text);
      if (text === '' || !Number.isFinite(value) || value < 0 || value > 100000000) {
        return res.status(400).json({ message: 'The spending limit must be an amount of 0 or more (0 means no limit).', field: 'expenseApprovalLimit' });
      }
      settings.expenseApprovalLimit = value;
    }
    // How many reminder emails one member may be sent in a contribution week; 0 is no limit.
    // Any admin can set this one: it is how the group talks to its members, not a rule about
    // money, and the treasurer who presses send is the person who feels a wrong number first.
    //
    // Out-of-range is refused rather than quietly clamped. A limit the office did not choose,
    // applied to a member the office cannot see being skipped, is the kind of silent correction
    // that ends with somebody insisting "it said one a week" about a setting that says nine.
    if (reminderMaxPerWeek !== undefined) {
      const value = Number(reminderMaxPerWeek);
      if (!Number.isInteger(value) || value < 0 || value > MAX_PER_WEEK_CEILING) {
        return res.status(400).json({
          message:
            `Reminders per member per week must be a whole number from 0 to ${MAX_PER_WEEK_CEILING} `
            + '(0 means no limit).',
          field: 'reminderMaxPerWeek',
        });
      }
      settings.reminderMaxPerWeek = normaliseMaxPerWeek(value);
    }
    // Who the group stops chasing, and the week that figure belongs to. Any admin may set these,
    // for the same reason as the weekly cap above: they decide how the group talks to its members,
    // not what the books say, and the person who feels a wrong number first is the one pressing
    // send. Out of range is refused rather than clamped, with the same reasoning as the cap.
    if (reminderMoneyLimit !== undefined) {
      // Money typed by hand, in the formats the ledger screen already accepts: "114,600",
      // "Ksh 114600", " 114600 ". The same person types into both screens, and a 400 about a comma
      // would teach nobody anything.
      const text = String(reminderMoneyLimit).trim().replace(/^ksh/i, '').replace(/[\s,\u00a0]/g, '');
      const value = Number(text);
      if (text === '' || !Number.isFinite(value) || value < 0 || value > MONEY_LIMIT_CEILING) {
        return res.status(400).json({
          message:
            `The money a member may be left alone with must be between 0 and `
            + `${MONEY_LIMIT_CEILING.toLocaleString('en-KE')} (0 tells every member who is behind).`,
          field: 'reminderMoneyLimit',
        });
      }
      settings.reminderMoneyLimit = normaliseMoneyLimit(value);
    }
    // Blank is a real answer here: it means "the week the books opened", which is the week the
    // figure above was measured in unless somebody says otherwise.
    if (reminderMoneyLimitWeek !== undefined) {
      const value = String(reminderMoneyLimitWeek ?? '').trim();
      if (value === '') {
        settings.reminderMoneyLimitWeek = null;
      } else {
        const week = Number(value);
        if (!Number.isInteger(week) || week < 1) {
          return res.status(400).json({
            message: 'The week the limit was measured in must be a whole week number, like 92.',
            field: 'reminderMoneyLimitWeek',
          });
        }
        settings.reminderMoneyLimitWeek = normaliseMoneyLimitWeek(week);
      }
    }
    if (weeklyTrackingStartDate !== undefined) {
      if (weeklyTrackingStartDate === null || weeklyTrackingStartDate === '') {
        settings.weeklyTrackingStartDate = null;
      } else {
        const parsed = new Date(weeklyTrackingStartDate);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({ message: 'Invalid weeklyTrackingStartDate' });
        }
        settings.weeklyTrackingStartDate = parsed;
      }
    }
    settings.updatedBy = req.user._id;

    await settings.save();
    if (replacedLogoId) await destroyImage(replacedLogoId);
    invalidateSettings();
    // Keep the legacy per-type amounts in step with the authoritative ones.
    await syncLedgerTypeAmounts(settings);
    await logAudit({
      action: 'update',
      entityType: 'Settings',
      entityId: settings._id,
      performedBy: req.user._id,
      before,
      after: snapshot(settings),
    });
    res.json({ settings });
  } catch (err) {
    next(err);
  }
}

module.exports = { getSettings, updateSettings };
