import mongoose from 'mongoose';

const { Schema, model, models } = mongoose;
const define = (name, schema) => models[name] || model(name, schema);

const opts = { timestamps: true };

/* ------------------------------- Society ------------------------------- */
const societySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    area: { type: String, default: '' },
    city: { type: String, default: '' },
    address: { type: String, default: '' },
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    status: { type: String, enum: ['Active', 'Onboarding', 'Inactive'], default: 'Onboarding' },
    // Share-back stays OFF (0) until a Society Administrator sets it.
    shareBackPercent: { type: Number, min: 0, max: 100, default: 0 },
    // Per-society automatic stirring switch; ON by default.
    autoStirEnabled: { type: Boolean, default: true },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* -------------------------------- User --------------------------------- */
const addressSchema = new Schema(
  {
    label: { type: String, default: 'Address' },
    line1: { type: String, required: true },
    line2: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, default: '' },
    pincode: { type: String, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: undefined },
    phone: { type: String, required: true, unique: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['resident', 'operator', 'society_admin', 'buyer', 'platform_admin'],
      required: true,
    },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', default: null },
    organisation: { type: String, default: '' },
    addresses: { type: [addressSchema], default: [] },
    active: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    anonymisedAt: { type: Date, default: null },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
userSchema.index({ email: 1 }, { unique: true, sparse: true });

/* ------------------------------ Household ------------------------------ */
const householdSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    code: { type: String, required: true },
    residentName: { type: String, default: '' },
    phone: { type: String, default: null },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    active: { type: Boolean, default: true },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
householdSchema.index({ societyId: 1, code: 1 }, { unique: true });

/* -------------------------------- Device ------------------------------- */
const commandSchema = new Schema(
  {
    commandId: { type: String, required: true },
    type: { type: String, enum: ['stir', 'spray', 'stop', 'reset', 'add_dry_material'], required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['pending', 'sent', 'executed', 'failed', 'cancelled'], default: 'pending' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
    sentAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    detail: { type: String, default: '' },
  },
  { _id: false }
);

const deviceSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    deviceId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true },
    location: { type: String, default: '' },
    apiKeyHash: { type: String, required: true },
    apiKeyLast4: { type: String, default: '' },
    apiKeyCreatedAt: { type: Date, default: Date.now },
    // Simulation mode lets the whole product be demoed without hardware.
    simulation: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    lastSeenAt: { type: Date, default: null },
    firmware: { type: String, default: '' },
    emergencyStop: { type: Boolean, default: false },
    emergencyStopAt: { type: Date, default: null },
    emergencyStopBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastStirAt: { type: Date, default: null },
    simState: {
      temp: { type: Number, default: 48 },
      moisture: { type: Number, default: 50 },
      boundBatchId: { type: Schema.Types.ObjectId, default: null },
    },
    counters: {
      date: { type: String, default: '' },
      stirCount: { type: Number, default: 0 },
      sprayLitres: { type: Number, default: 0 },
    },
    commands: { type: [commandSchema], default: [] },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* -------------------------------- Batch -------------------------------- */
const harvestSchema = new Schema(
  {
    finalWeightKg: { type: Number },
    harvestedAt: { type: Date },
    harvestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String },
    finalMoisture: { type: Number },
    curingDaysAtHarvest: { type: Number },
    peakTemperatureAtHarvest: { type: Number },
  },
  { _id: false }
);

const stageHistorySchema = new Schema(
  {
    stage: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: 'System' },
  },
  { _id: false }
);

const batchEventSchema = new Schema(
  {
    type: { type: String, required: true },
    title: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: 'System' },
    data: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const correctionSchema = new Schema({
  type: { type: String, enum: ['spray', 'dry_material'], required: true },
  quantity: { type: Number, required: true },
  unit: { type: String, default: '' },
  material: { type: String, default: '' },
  beforeMoisture: { type: Number, default: null },
  afterMoisture: { type: Number, default: null },
  target: { type: Number, default: null },
  improved: { type: Boolean, default: null },
  delta: { type: Number, default: null },
  recheckPending: { type: Boolean, default: false },
  simulated: { type: Boolean, default: false },
  note: { type: String, default: '' },
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  byName: { type: String, default: '' },
});

const labReportParameterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    value: { type: String, required: true, trim: true },
    unit: { type: String, default: '', trim: true },
    method: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const labReportFileSchema = new Schema(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

// Structured lab report attached to a batch by the Processing Operator. Nutrient,
// organic or edible-crop claims may only cite values recorded here.
const labReportSchema = new Schema(
  {
    labName: { type: String, required: true, trim: true },
    reportNumber: { type: String, required: true, trim: true },
    reportedAt: { type: Date, required: true },
    sampleDate: { type: Date, default: null },
    summary: { type: String, default: '', trim: true },
    parameters: { type: [labReportParameterSchema], default: [] },
    file: { type: labReportFileSchema, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedByName: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const batchSchema = new Schema(
  {
    batchId: { type: String, required: true, unique: true },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    deviceId: { type: String, required: true },
    wasteType: { type: String, required: true },
    startingWeightKg: { type: Number, default: 0, min: 0 },
    date: { type: Date, default: Date.now },
    source: { type: String, default: '' },
    stage: { type: String, enum: ['Active', 'Curing', 'Ready for Harvest'], default: 'Active' },
    stageHistory: { type: [stageHistorySchema], default: [] },
    curingStartedAt: { type: Date, default: null },
    readyAt: { type: Date, default: null },
    peakTemperature: { type: Number, default: 0 },
    dryMaterialAddedKg: { type: Number, default: 0 },
    events: { type: [batchEventSchema], default: [] },
    corrections: { type: [correctionSchema], default: [] },
    inspection: {
      result: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
      checklist: { type: Schema.Types.Mixed, default: {} },
      notes: { type: String, default: '' },
      inspectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      inspectedAt: { type: Date, default: null },
      byName: { type: String, default: '' },
    },
    labReport: { type: labReportSchema, default: null },
    harvest: { type: harvestSchema, default: null },
    // Inventory accounting (starts at 0; stock enters when bags are packed).
    totalPackedKg: { type: Number, default: 0 },
    unlistedKg: { type: Number, default: 0 },
    reservedKg: { type: Number, default: 0 },
    soldKg: { type: Number, default: 0 },
    reusedKg: { type: Number, default: 0 },
    passportToken: { type: String, required: true, unique: true },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
batchSchema.index({ societyId: 1, date: -1 });

/* ------------------------------- Deposit ------------------------------- */
const depositSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    batchId: { type: String, required: true },
    weightKg: { type: Number, required: true, min: 0.05 },
    deviceId: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    status: { type: String, enum: ['pending', 'verified', 'flagged'], default: 'pending' },
    contaminationFlag: { type: Boolean, default: false },
    reason: { type: String, default: '' },
    removedItems: {
      type: [{ type: String, enum: ['plastic', 'glass', 'metal', 'other'] }],
      default: [],
    },
    source: { type: String, enum: ['device', 'simulation'], default: 'simulation' },
    sessionId: { type: Schema.Types.ObjectId, ref: 'DepositSession', default: null },
    verifiedByName: { type: String, default: '' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
depositSchema.index({ societyId: 1, householdId: 1, timestamp: -1 });

const depositSessionSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    deviceId: { type: String, required: true },
    batchId: { type: String, required: true },
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['open', 'completed', 'expired', 'cancelled'], default: 'open' },
    expiresAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    depositId: { type: Schema.Types.ObjectId, ref: 'Deposit', default: null },
  },
  opts
);

/* ----------------------------- SensorReading --------------------------- */
const sensorReadingSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    deviceId: { type: String, required: true },
    batchId: { type: String, default: null },
    temperature: { type: Number, default: null },
    moisture: { type: Number, default: null },
    weightKg: { type: Number, default: null },
    timestamp: { type: Date, default: Date.now, index: true },
    source: { type: String, enum: ['hardware', 'simulated'], required: true },
    demo: { type: Boolean, default: false },
    fault: { type: String, default: null },
  },
  { timestamps: false }
);
sensorReadingSchema.index({ deviceId: 1, timestamp: -1 });
sensorReadingSchema.index({ batchId: 1, timestamp: 1 });

/* ----------------------------- PackagedBag ----------------------------- */
const packagedBagSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    batchId: { type: String, required: true },
    bagCode: { type: String, required: true, unique: true },
    weightKg: { type: Number, required: true },
    qrToken: { type: String, required: true, unique: true },
    packedAt: { type: Date, default: Date.now },
    packedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    intendedUse: { type: String, required: true },
    status: { type: String, default: 'in_stock' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* ------------------------------- Listing ------------------------------- */
const listingSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    batchId: { type: String, required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerType: { type: String, enum: ['society', 'resident'], required: true },
    sellerName: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    pricePerKg: { type: Number, required: true, min: 1, max: 500 },
    quantityKg: { type: Number, required: true, min: 0.1 },
    availableKg: { type: Number, required: true, min: 0 },
    reservedKg: { type: Number, default: 0, min: 0 },
    soldKg: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['pending_approval', 'active', 'paused', 'rejected', 'removed'],
      default: 'pending_approval',
    },
    rejectionReason: { type: String, default: '' },
    photos: {
      type: [
        new Schema(
          {
            dataUrl: { type: String, required: true },
            contentType: { type: String, required: true },
            size: { type: Number, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    intendedUse: { type: String, required: true },
    qualitySummary: { type: String, default: '' },
    maturityLabel: { type: String, default: 'Fully cured' },
    qualityScore: { type: Number, default: 0 },
    passportToken: { type: String, required: true },
    removedReason: { type: String, default: '' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
listingSchema.index({ status: 1, societyId: 1 });

/* -------------------------------- Cart --------------------------------- */
const cartSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [
      {
        _id: false,
        listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
        quantityKg: { type: Number, required: true, min: 0.1 },
      },
    ],
  },
  opts
);

/* -------------------------------- Order -------------------------------- */
const orderSchema = new Schema(
  {
    orderNo: { type: String, required: true, unique: true },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    buyerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    buyerName: { type: String, required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerType: { type: String, enum: ['society', 'resident'], required: true },
    sellerName: { type: String, required: true },
    items: [
      {
        _id: false,
        listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
        batchId: { type: String, required: true },
        title: { type: String, required: true },
        quantityKg: { type: Number, required: true },
        pricePerKg: { type: Number, required: true },
        lineTotal: { type: Number, required: true },
        photo: { type: String, default: '' },
      },
    ],
    subtotal: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    status: {
      type: String,
      enum: ['Requested', 'Confirmed', 'Dispatched', 'Delivered', 'Cancelled'],
      default: 'Requested',
    },
    paymentMethod: { type: String, default: 'cash_on_delivery' },
    paymentStatus: { type: String, enum: ['pending', 'collected'], default: 'pending' },
    deliveryMethod: { type: String, enum: ['delivery', 'pickup'], default: 'delivery' },
    deliveryAddress: {
      line1: String,
      line2: String,
      city: String,
      state: String,
      pincode: String,
      label: String,
    },
    timeline: {
      type: [
        new Schema(
          {
            status: { type: String, required: true },
            at: { type: Date, default: Date.now },
            by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
            byName: { type: String, default: '' },
            note: { type: String, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    cancelReason: { type: String, default: '' },
    disputed: { type: Boolean, default: false },
    disputeNote: { type: String, default: '' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);
orderSchema.index({ societyId: 1, createdAt: -1 });
orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, createdAt: -1 });

/* -------------------------------- Review ------------------------------- */
const reviewSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
    batchId: { type: String, required: true },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    buyerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, default: '', maxlength: 800 },
    hidden: { type: Boolean, default: false },
    hiddenReason: { type: String, default: '' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* ------------------------------ Wishlist ------------------------------- */
const wishlistSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    listingIds: [{ type: Schema.Types.ObjectId, ref: 'Listing' }],
  },
  opts
);

/* ---------------------------- Notification ----------------------------- */
const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', default: null },
    type: { type: String, default: 'info' },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    link: { type: String, default: '' },
    read: { type: Boolean, default: false },
  },
  opts
);
notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

/* -------------------------------- Alert -------------------------------- */
const alertSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    deviceId: { type: String, required: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'Batch', default: null },
    batchCode: { type: String, default: '' },
    type: { type: String, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    title: { type: String, required: true },
    message: { type: String, default: '' },
    data: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['open', 'acknowledged', 'resolved'], default: 'open' },
    acknowledgedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    acknowledgedByName: { type: String, default: '' },
    acknowledgedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedByName: { type: String, default: '' },
    resolvedAt: { type: Date, default: null },
  },
  opts
);
alertSchema.index({ deviceId: 1, status: 1, createdAt: -1 });
alertSchema.index({ societyId: 1, status: 1, createdAt: -1 });

/* ------------------------------ AuditLog ------------------------------- */
const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: 'anonymous' },
    actorName: { type: String, default: 'Unknown' },
    action: { type: String, required: true },
    targetType: { type: String, default: '' },
    targetId: { type: String, default: '' },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', default: null },
    details: { type: Schema.Types.Mixed, default: {} },
    ip: { type: String, default: '' },
  },
  { timestamps: true }
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

/* --------------------------- DryWastePartner --------------------------- */
const partnerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    areas: { type: [String], default: [] },
    materials: {
      type: [{ type: String, enum: ['paper', 'plastic', 'glass', 'metal', 'e-waste', 'clothes'] }],
      default: [],
    },
    type: { type: String, enum: ['pickup', 'dropoff'], default: 'dropoff' },
    contactPhone: { type: String, default: '' },
    bookingUrl: { type: String, default: '' },
    address: { type: String, default: '' },
    status: { type: String, enum: ['confirmed', 'hidden'], default: 'hidden' },
    confirmedOn: { type: Date, default: null },
    confirmedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedByName: { type: String, default: '' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* ---------------------------- ReuseRecord ------------------------------ */
const reuseRecordSchema = new Schema(
  {
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    batchId: { type: String, required: true },
    quantityKg: { type: Number, required: true, min: 0.01 },
    purpose: { type: String, enum: ['society_garden', 'residents', 'other'], required: true },
    note: { type: String, default: '' },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    recordedByName: { type: String, default: '' },
    seededDemo: { type: Boolean, default: false },
  },
  opts
);

/* ----------------------- Settings / sessions etc. ---------------------- */
const settingsSchema = new Schema(
  {
    key: { type: String, default: 'global', unique: true },
    values: { type: Schema.Types.Mixed, default: {} },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  opts
);

const refreshSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    csrfHash: { type: String, required: true },
    tokenVersion: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true }
);
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const passwordResetSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const counterSchema = new Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

export const Society = define('Society', societySchema);
export const User = define('User', userSchema);
export const Household = define('Household', householdSchema);
export const Device = define('Device', deviceSchema);
export const Batch = define('Batch', batchSchema);
export const Deposit = define('Deposit', depositSchema);
export const DepositSession = define('DepositSession', depositSessionSchema);
export const SensorReading = define('SensorReading', sensorReadingSchema);
export const PackagedBag = define('PackagedBag', packagedBagSchema);
export const Listing = define('Listing', listingSchema);
export const Cart = define('Cart', cartSchema);
export const Order = define('Order', orderSchema);
export const Review = define('Review', reviewSchema);
export const Wishlist = define('Wishlist', wishlistSchema);
export const Notification = define('Notification', notificationSchema);
export const Alert = define('Alert', alertSchema);
export const AuditLog = define('AuditLog', auditLogSchema);
export const DryWastePartner = define('DryWastePartner', partnerSchema);
export const ReuseRecord = define('ReuseRecord', reuseRecordSchema);
export const Settings = define('Settings', settingsSchema);
export const RefreshSession = define('RefreshSession', refreshSessionSchema);
export const PasswordResetToken = define('PasswordResetToken', passwordResetSchema);
export const Counter = define('Counter', counterSchema);
