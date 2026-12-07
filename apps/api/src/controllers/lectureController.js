import { isLectureIdentityDuplicate } from '../utils/lectureIdentity.js';
import { sendTransactionFailure } from '../utils/transactions.js';
import { logFailure, sendServerFailure } from '../utils/errors.js';
import * as lectures from '../services/lectureService.js';

function domainFailure(res, error) {
  if (error.code !== 'LECTURE_REJECTED') return false;
  res.status(error.status).json({ success: false, message: error.message, ...(error.errors ? { errors: error.errors } : {}) });
  return true;
}
const duplicateLecture = res => res.status(400).json({ success: false,
  message: 'Lecture with this number already exists for this class and date' });

export async function createLecture(req, res) {
  try {
    const lecture = await lectures.createLecture({ actor: req.user.toObject(), body: req.body });
    res.status(201).json({ success: true, message: 'Lecture created successfully', data: { lecture } });
  } catch (error) {
    if (isLectureIdentityDuplicate(error)) return duplicateLecture(res);
    if (domainFailure(res, error)) return;
    sendServerFailure(req, res, 'Create lecture failed', error, 'Error creating lecture');
  }
}

export async function getTeacherLectures(req, res) {
  try {
    const data = await lectures.listTeacherLectures({ actorId: req.user._id, query: req.query });
    res.json({ success: true, data });
  } catch (error) {
    if (error.status !== 400) logFailure(req, 'Get lectures failed', error);
    res.status(error.status === 400 ? 400 : 500).json({ success: false,
      message: error.status === 400 ? 'Invalid lecture filters' : 'Error fetching lectures' });
  }
}

export async function getStudentLectures(req, res) {
  try {
    const data = await lectures.listStudentLectures({ actor: req.user.toObject(), query: req.query });
    res.json({ success: true, data });
  } catch (error) {
    if (error.status !== 400) logFailure(req, 'Get student lectures failed', error);
    res.status(error.status === 400 ? 400 : 500).json({ success: false,
      message: error.status === 400 ? 'Invalid lecture filters' : 'Error fetching lectures' });
  }
}

export async function getLecture(req, res) {
  try {
    const lecture = await lectures.getLecture({ actor: req.user.toObject(), lectureId: req.params.id });
    res.json({ success: true, data: { lecture } });
  } catch (error) {
    if (domainFailure(res, error)) return;
    sendServerFailure(req, res, 'Get lecture failed', error, 'Error fetching lecture');
  }
}

export async function updateLecture(req, res) {
  try {
    const lecture = await lectures.updateLecture({ actor: req.user.toObject(), lectureId: req.params.id, body: req.body });
    res.json({ success: true, message: 'Lecture updated successfully', data: { lecture } });
  } catch (error) {
    if (isLectureIdentityDuplicate(error)) return duplicateLecture(res);
    if (domainFailure(res, error)) return;
    sendServerFailure(req, res, 'Update lecture failed', error, 'Error updating lecture');
  }
}

export async function deleteLecture(req, res) {
  try {
    await lectures.deleteLecture({ actor: req.user.toObject(), lectureId: req.params.id });
    res.json({ success: true, message: 'Lecture deleted successfully' });
  } catch (error) {
    if (domainFailure(res, error)) return;
    sendServerFailure(req, res, 'Delete lecture failed', error, 'Error deleting lecture');
  }
}

export async function startQRSession(req, res) {
  try {
    const result = await lectures.startLectureSession({ lectureId: req.params.id, actorId: req.user._id });
    res.json({ success: true, message: result.reused ? 'QR session already active' : 'QR session started successfully', data: result.data });
  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    if (domainFailure(res, error)) return;
    logFailure(req, 'Start QR session failed', error);
    res.status(error.code === 'QR_CONFIG' ? 503 : 500).json({ success: false, message: 'Unable to start QR session' });
  }
}
