import { lectureIdentityDay, isLectureIdentityDuplicate } from '../utils/lectureIdentity.js';
import { lectureValidationErrors, validLectureTimeRange } from '../middleware/validation.js';
import { Lecture, User, QRSession } from '../models/index.js';
import { startSession, isEligibleStudent } from '../utils/sessionLifecycle.js';
import { displaySession } from '../utils/qrGenerator.js';
import { withAttendanceCounts, liveQrFilter, attendanceSortedLectures } from '../utils/lectureAttendance.js';
import { reportOptions } from '../utils/reportQueries.js';
import { studentLectureQuery } from '../utils/studentLectureQuery.js';
import { sendTransactionFailure } from '../utils/transactions.js';
import { logFailure, sendServerFailure } from '../utils/errors.js';

const duplicateLecture = res => res.status(400).json({ success: false,
  message: 'Lecture with this number already exists for this class and date' });

// @desc    Create new lecture
// @route   POST /api/lectures
// @access  Private (Teachers only)
export const createLecture = async (req, res) => {
  try {
    const {
      lectureNumber,
      lectureName,
      subject,
      class: lectureClass,
      section,
      date,
      startTime,
      endTime
    } = req.body;

    // Validate teacher
    if (req.user.role !== 'teacher') {
      return res.status(403).json({
        success: false,
        message: 'Only teachers can create lectures'
      });
    }

    // Match the requested Asia/Kolkata calendar day, including legacy non-midnight dates.
    const { start, end } = reportOptions({ startDate: date, endDate: date });
    const existingLecture = await Lecture.findOne({
      teacherId: req.user._id,
      lectureNumber,
      class: lectureClass,
      section,
      date: { $gte: new Date(start), $lt: new Date(end) }
    }, null, { collation: { locale: 'simple' } });

    if (existingLecture) {
      return res.status(400).json({
        success: false,
        message: 'Lecture with this number already exists for this class and date'
      });
    }

    // Create lecture
    const lecture = await Lecture.create({
      lectureNumber,
      lectureName,
      subject,
      class: lectureClass,
      section,
      department: req.user.department,
      teacherId: req.user._id,
      teacherName: req.user.name,
      date: new Date(date),
      startTime,
      endTime,
      status: 'scheduled'
    });

    res.status(201).json({
      success: true,
      message: 'Lecture created successfully',
      data: {
        lecture
      }
    });

  } catch (error) {
    if (isLectureIdentityDuplicate(error)) return duplicateLecture(res);
    sendServerFailure(req, res, 'Create lecture failed', error, 'Error creating lecture');
  }
};

// @desc    Get all lectures for teacher
// @route   GET /api/lectures
// @access  Private (Teachers)
export const getTeacherLectures = async (req, res) => {
  try {
    if (Object.keys(req.query).some(key => !['page', 'limit', 'status', 'class', 'sortBy'].includes(key))) {
      throw Object.assign(new Error('Invalid lecture filters'), { status: 400 });
    }
    const { page, limit, class: filterClass } = reportOptions(req.query);
    const { status, sortBy = 'date' } = req.query;
    if ((status !== undefined && (typeof status !== 'string' || !['scheduled', 'active', 'completed', 'cancelled'].includes(status))) ||
        typeof sortBy !== 'string' || !['date', 'status', 'attendance'].includes(sortBy)) {
      throw Object.assign(new Error('Invalid lecture filters'), { status: 400 });
    }

    // Build filter
    const filter = { teacherId: req.user._id, deletedAt: null };
    if (status) filter.status = status;
    if (filterClass) filter.class = filterClass;

    const [lectures, total, active] = await Promise.all([
      sortBy === 'attendance' ? attendanceSortedLectures(filter, page, limit) : Lecture.find(filter).sort(sortBy === 'status' ? { status: 1, date: -1, startTime: -1, _id: -1 } : { date: -1, startTime: -1, _id: -1 })
        .limit(limit).skip((page - 1) * limit),
      Lecture.countDocuments(filter),
      QRSession.aggregate([
        { $match: liveQrFilter() },
        { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
        { $unwind: '$lecture' },
        { $match: Object.fromEntries(Object.entries(filter).map(([key, value]) => ['lecture.' + key, value])) },
        { $group: { _id: '$lectureId' } }, { $count: 'count' },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        lectures: await withAttendanceCounts(lectures),
        summary: { totalLectures: total, activeSessions: active[0]?.count || 0 },
        pagination: {
          current: page,
          pages: Math.ceil(total / limit),
          total
        }
      }
    });

  } catch (error) {
    if (error.status !== 400) logFailure(req, 'Get lectures failed', error);
    res.status(error.status === 400 ? 400 : 500).json({
      success: false,
      message: error.status === 400 ? 'Invalid lecture filters' : 'Error fetching lectures'
    });
  }
};

// @desc    Get student's lectures
// @route   GET /api/lectures/student
// @access  Private (Students)
export const getStudentLectures = async (req, res) => {
  try {
    const { filter, sort, page, limit, skip } = studentLectureQuery(req.user, req.query);
    const [lectures, total] = await Promise.all([
      Lecture.find(filter).sort(sort).limit(limit).skip(skip),
      Lecture.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        lectures: await withAttendanceCounts(lectures),
        pagination: {
          current: page,
          pages: Math.ceil(total / limit),
          total
        }
      }
    });

  } catch (error) {
    if (error.status !== 400) logFailure(req, 'Get student lectures failed', error);
    res.status(error.status === 400 ? 400 : 500).json({
      success: false,
      message: error.status === 400 ? 'Invalid lecture filters' : 'Error fetching lectures'
    });
  }
};

// @desc    Get single lecture
// @route   GET /api/lectures/:id
// @access  Private
export const getLecture = async (req, res) => {
  try {
    const lecture = await Lecture.findById(req.params.id);

    if (!lecture || lecture.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Lecture not found'
      });
    }

    // Check permission
    if (req.user.role === 'teacher' && lecture.teacherId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    if (req.user.role === 'student' && !isEligibleStudent(lecture, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    res.json({
      success: true,
      data: { lecture: (await withAttendanceCounts([lecture]))[0] }
    });

  } catch (error) {
    sendServerFailure(req, res, 'Get lecture failed', error, 'Error fetching lecture');
  }
};

// @desc    Update lecture
// @route   PUT /api/lectures/:id
// @access  Private (Teachers only)
export const updateLecture = async (req, res) => {
  try {
    const lecture = await Lecture.findById(req.params.id);

    if (!lecture || lecture.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Lecture not found'
      });
    }

    // Check if teacher owns this lecture
    if (lecture.teacherId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Cannot update active or completed lectures
    if (lecture.status === 'active' || lecture.status === 'completed') {
      return res.status(400).json({
        success: false,
        message: 'Cannot update active or completed lectures'
      });
    }

    const errors = lectureValidationErrors(req.body, true);
    if (errors.length) return res.status(400).json({ success: false, message: 'Validation failed', errors });
    if (!validLectureTimeRange(req.body.startTime ?? lecture.startTime, req.body.endTime ?? lecture.endTime)) {
      return res.status(400).json({ success: false, message: 'End time must be later than start time' });
    }
    const updatedLecture = await Lecture.findOneAndUpdate(
      { _id: lecture._id, teacherId: req.user._id, deletedAt: null, status: { $nin: ['active', 'completed'] },
        startTime: lecture.startTime, endTime: lecture.endTime, date: lecture.date,
        lectureNumber: lecture.lectureNumber, class: lecture.class, section: lecture.section },
      { $set: { ...req.body, identityDay: lectureIdentityDay(req.body.date ?? lecture.date) } },
      { new: true, runValidators: true, collation: { locale: 'simple' } }
    );
    if (!updatedLecture) {
      return res.status(409).json({ success: false, message: 'Lecture changed; reload before updating' });
    }

    res.json({
      success: true,
      message: 'Lecture updated successfully',
      data: { lecture: (await withAttendanceCounts([updatedLecture]))[0] }
    });

  } catch (error) {
    if (isLectureIdentityDuplicate(error)) return duplicateLecture(res);
    sendServerFailure(req, res, 'Update lecture failed', error, 'Error updating lecture');
  }
};

// @desc    Delete lecture
// @route   DELETE /api/lectures/:id
// @access  Private (Teachers only)
export const deleteLecture = async (req, res) => {
  try {
    const lecture = await Lecture.findById(req.params.id);

    if (!lecture || lecture.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Lecture not found'
      });
    }

    // Check if teacher owns this lecture
    if (lecture.teacherId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    // Cannot delete active lectures
    if (lecture.status === 'active') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete active lectures'
      });
    }

    const deleted = await Lecture.findOneAndUpdate({ _id: lecture._id, teacherId: req.user._id, status: { $ne: 'active' }, deletedAt: null },
      { $set: { deletedAt: new Date(), ...(lecture.status === 'scheduled' ? { status: 'cancelled' } : {}) } });
    if (!deleted) return res.status(409).json({ success: false, message: 'Lecture changed; reload before deleting' });

    res.json({
      success: true,
      message: 'Lecture deleted successfully'
    });

  } catch (error) {
    sendServerFailure(req, res, 'Delete lecture failed', error, 'Error deleting lecture');
  }
};

// @desc    Start QR session for lecture
// @route   POST /api/lectures/:id/start-qr
// @access  Private (Teachers only)
export const startQRSession = async (req, res) => {
  try {
    const result = await startSession(req.params.id, req.user._id);
    if (result.status) return res.status(result.status).json({ success: false, message: result.message });
    const display = await displaySession(result.session);
    res.json({ success: true, message: result.reused ? 'QR session already active' : 'QR session started successfully',
      data: { ...display, startTime: result.session.startTime, endTime: result.session.endTime,
        duration: 60000, refreshInterval: 6000, reused: result.reused } });
  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    logFailure(req, 'Start QR session failed', error);
    res.status(error.code === 'QR_CONFIG' ? 503 : 500).json({ success: false, message: 'Unable to start QR session' });
  }
};
