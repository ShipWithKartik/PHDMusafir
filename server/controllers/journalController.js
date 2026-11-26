const Journal = require('../models/Journal');
const { getPagination } = require('../utils/validation');

const validationResponse = (res, error) => {
  const messages = Object.values(error.errors).map((e) => e.message);
  return res.status(400).json({ success: false, message: messages.join(', ') });
};

// GET all journals (public) — supports ?page=&limit=
exports.getJournals = async (req, res) => {
  try {
    const p = getPagination(req.query);
    const [journals, total] = await Promise.all([
      Journal.find().populate('author', 'name profilePicture').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
      Journal.countDocuments(),
    ]);
    res.status(200).json({ success: true, count: journals.length, pagination: p.meta(total), data: journals });
  } catch (error) {
    console.error('getJournals error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// GET single journal (public)
exports.getJournal = async (req, res) => {
  try {
    const journal = await Journal.findById(req.params.id).populate('author', 'name profilePicture');
    if (!journal) return res.status(404).json({ success: false, message: 'Journal not found' });
    res.status(200).json({ success: true, data: journal });
  } catch (error) {
    console.error('getJournal error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// POST new journal (admin only)
exports.createJournal = async (req, res) => {
  try {
    const { title, content } = req.body;
    const journal = await Journal.create({ title, content, author: req.user._id });
    res.status(201).json({ success: true, data: journal });
  } catch (error) {
    if (error.name === 'ValidationError') return validationResponse(res, error);
    console.error('createJournal error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT update journal (admin only) — only the fields that were sent are changed
exports.updateJournal = async (req, res) => {
  try {
    const update = {};
    if (req.body.title !== undefined) update.title = req.body.title;
    if (req.body.content !== undefined) update.content = req.body.content;
    const journal = await Journal.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!journal) return res.status(404).json({ success: false, message: 'Journal not found' });
    res.status(200).json({ success: true, data: journal });
  } catch (error) {
    if (error.name === 'ValidationError') return validationResponse(res, error);
    console.error('updateJournal error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// DELETE journal (admin only)
exports.deleteJournal = async (req, res) => {
  try {
    const journal = await Journal.findByIdAndDelete(req.params.id);
    if (!journal) return res.status(404).json({ success: false, message: 'Journal not found' });
    res.status(200).json({ success: true, data: {} });
  } catch (error) {
    console.error('deleteJournal error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
