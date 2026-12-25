class UserProfile {
  final String id;
  final String email;
  final String name;
  final String role;
  final String? photoUrl;
  final String? teacherVerificationStatus;
  final List<String> branchIds;

  const UserProfile({
    required this.id,
    required this.email,
    required this.name,
    required this.role,
    this.photoUrl,
    this.teacherVerificationStatus,
    this.branchIds = const <String>[],
  });

  bool get isVerifiedTeacher =>
      role == 'teacher' &&
      (teacherVerificationStatus == 'approved' ||
          (teacherVerificationStatus == null && branchIds.isNotEmpty));

  bool get isStaff => role == 'teacher' || role == 'admin';

  String get initials {
    final parts = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.isEmpty) return 'CA';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    final rawBranches = json['branchIds'] as List<dynamic>? ?? <dynamic>[];
    return UserProfile(
      id: json['id'] as String? ?? '',
      email: json['email'] as String? ?? '',
      name: json['name'] as String? ?? 'User',
      role: (json['role'] as String? ?? 'student').toLowerCase(),
      photoUrl: json['photoUrl'] as String?,
      teacherVerificationStatus: json['teacherVerificationStatus'] as String?,
      branchIds: rawBranches.map((e) => e.toString()).toList(),
    );
  }
}

class TimetableSubject {
  final String id;
  final String name;
  final String code;
  final String hexColor;

  const TimetableSubject({
    required this.id,
    required this.name,
    required this.code,
    required this.hexColor,
  });

  factory TimetableSubject.fromJson(Map<String, dynamic> json) {
    final slot = json['colorSlot'] as Map<String, dynamic>?;
    return TimetableSubject(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Subject',
      code: json['code'] as String? ?? '',
      hexColor: slot?['hexColor'] as String? ?? '#0D9488',
    );
  }
}

/// Schedule cell DTO. Intentionally omits room numbers per project rules.
class TimetableCell {
  final String id;
  final int dayOfWeek;
  final String startsAt;
  final String endsAt;
  final TimetableSubject subject;

  const TimetableCell({
    required this.id,
    required this.dayOfWeek,
    required this.startsAt,
    required this.endsAt,
    required this.subject,
  });

  factory TimetableCell.fromJson(Map<String, dynamic> json) {
    return TimetableCell(
      id: json['id'] as String? ?? '',
      dayOfWeek: (json['dayOfWeek'] as num?)?.toInt() ?? 1,
      startsAt: json['startsAt'] as String? ?? '',
      endsAt: json['endsAt'] as String? ?? '',
      subject: TimetableSubject.fromJson(
        (json['subject'] as Map<String, dynamic>?) ?? <String, dynamic>{},
      ),
    );
  }
}

class CurrentNextClasses {
  final TimetableCell? currentClass;
  final TimetableCell? nextClass;

  const CurrentNextClasses({this.currentClass, this.nextClass});

  factory CurrentNextClasses.fromJson(Map<String, dynamic> json) {
    final currentRaw = json['currentClass'] as Map<String, dynamic>?;
    final nextRaw = json['nextClass'] as Map<String, dynamic>?;
    return CurrentNextClasses(
      currentClass:
          currentRaw == null ? null : TimetableCell.fromJson(currentRaw),
      nextClass: nextRaw == null ? null : TimetableCell.fromJson(nextRaw),
    );
  }
}

class EventItem {
  final String id;
  final String title;
  final String? description;
  final String type;
  final String status;
  final String? location;
  final bool isPostponed;
  final String startsAt;

  const EventItem({
    required this.id,
    required this.title,
    this.description,
    required this.type,
    required this.status,
    this.location,
    required this.isPostponed,
    required this.startsAt,
  });

  factory EventItem.fromJson(Map<String, dynamic> json) {
    return EventItem(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      description: json['description'] as String?,
      type: json['type'] as String? ?? 'academic',
      status: json['status'] as String? ?? 'published',
      location: json['location'] as String?,
      isPostponed: json['isPostponed'] as bool? ?? false,
      startsAt: json['startsAt'] as String? ?? '',
    );
  }
}

class LibraryResource {
  final String id;
  final String originalName;
  final String? generatedName;
  final String? summary;
  final String? category;
  final String? subjectName;
  final String? moduleName;
  final String? mimeType;
  final String? classId;
  final String? downloadUrl;
  final int version;
  final bool isBookmarked;

  const LibraryResource({
    required this.id,
    required this.originalName,
    this.generatedName,
    this.summary,
    this.category,
    this.subjectName,
    this.moduleName,
    this.mimeType,
    this.classId,
    this.downloadUrl,
    required this.version,
    required this.isBookmarked,
  });

  String get displayTitle {
    final g = generatedName?.trim();
    return (g != null && g.isNotEmpty) ? g : originalName;
  }

  LibraryResource copyWith({bool? isBookmarked}) {
    return LibraryResource(
      id: id,
      originalName: originalName,
      generatedName: generatedName,
      summary: summary,
      category: category,
      subjectName: subjectName,
      moduleName: moduleName,
      mimeType: mimeType,
      classId: classId,
      downloadUrl: downloadUrl,
      version: version,
      isBookmarked: isBookmarked ?? this.isBookmarked,
    );
  }

  factory LibraryResource.fromJson(Map<String, dynamic> json) {
    return LibraryResource(
      id: json['id'] as String? ?? '',
      originalName: json['originalName'] as String? ?? 'Document',
      generatedName: json['generatedName'] as String?,
      summary: json['summary'] as String?,
      category: json['category'] as String?,
      subjectName: json['subjectName'] as String?,
      moduleName: json['moduleName'] as String?,
      mimeType: json['mimeType'] as String?,
      classId: json['classId'] as String?,
      downloadUrl: json['downloadUrl'] as String?,
      version: (json['version'] as num?)?.toInt() ?? 1,
      isBookmarked: json['isBookmarked'] as bool? ?? false,
    );
  }
}

class NotificationItem {
  final String id;
  final String type;
  final String title;
  final String body;
  final String? readAt;
  final String createdAt;

  const NotificationItem({
    required this.id,
    required this.type,
    required this.title,
    required this.body,
    this.readAt,
    required this.createdAt,
  });

  bool get isUnread => readAt == null || readAt!.isEmpty;

  NotificationItem copyWith({String? readAt}) {
    return NotificationItem(
      id: id,
      type: type,
      title: title,
      body: body,
      readAt: readAt ?? this.readAt,
      createdAt: createdAt,
    );
  }

  factory NotificationItem.fromJson(Map<String, dynamic> json) {
    return NotificationItem(
      id: json['id'] as String? ?? '',
      type: json['type'] as String? ?? 'system',
      title: json['title'] as String? ?? '',
      body: json['body'] as String? ?? '',
      readAt: json['readAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class PendingStudentItem {
  final String enrollmentId;
  final String studentName;
  final String? rollNumber;
  final String sectionName;

  const PendingStudentItem({
    required this.enrollmentId,
    required this.studentName,
    this.rollNumber,
    required this.sectionName,
  });

  factory PendingStudentItem.fromJson(Map<String, dynamic> json) {
    return PendingStudentItem(
      enrollmentId: json['enrollmentId'] as String? ?? '',
      studentName: json['studentName'] as String? ?? '',
      rollNumber: json['rollNumber'] as String?,
      sectionName: json['sectionName'] as String? ?? '',
    );
  }
}

class ClassRoom {
  final String id;
  final String name;
  final String? description;
  final String? inviteCode;
  final String? semesterName;
  final int studentCount;
  final int fileCount;
  final int eventCount;
  final bool canManageClass;

  const ClassRoom({
    required this.id,
    required this.name,
    this.description,
    this.inviteCode,
    this.semesterName,
    this.studentCount = 0,
    this.fileCount = 0,
    this.eventCount = 0,
    this.canManageClass = false,
  });

  factory ClassRoom.fromJson(Map<String, dynamic> json) {
    final displayName = (json['customName'] as String?)?.trim();
    final baseName = (json['name'] as String?)?.trim() ?? 'Class';
    final sem = json['semesterName'] as String? ?? json['semesterLabel'] as String?;
    return ClassRoom(
      id: json['id'] as String? ?? '',
      name: (displayName != null && displayName.isNotEmpty) ? displayName : baseName,
      description: json['description'] as String?,
      inviteCode: (json['studentInviteCode'] as String?) ??
          (json['inviteCode'] as String?),
      semesterName: sem,
      studentCount: (json['activeStudentCount'] as num?)?.toInt() ??
          (json['studentCount'] as num?)?.toInt() ??
          0,
      fileCount: (json['fileCount'] as num?)?.toInt() ?? 0,
      eventCount: (json['eventCount'] as num?)?.toInt() ?? 0,
      canManageClass: json['canManageClass'] as bool? ?? false,
    );
  }
}

class ClassMessageItem {
  final String id;
  final String classId;
  final String senderId;
  final String senderName;
  final String senderRole;
  final String body;
  final String? attachmentName;
  final String? attachmentUrl;
  final String createdAt;

  const ClassMessageItem({
    required this.id,
    required this.classId,
    required this.senderId,
    required this.senderName,
    required this.senderRole,
    required this.body,
    this.attachmentName,
    this.attachmentUrl,
    required this.createdAt,
  });

  factory ClassMessageItem.fromJson(Map<String, dynamic> json) {
    return ClassMessageItem(
      id: json['id'] as String? ?? '',
      classId: json['classId'] as String? ?? '',
      senderId: json['senderId'] as String? ?? '',
      senderName: json['senderName'] as String? ?? 'Member',
      senderRole: (json['senderRole'] as String? ?? 'student').toLowerCase(),
      body: json['body'] as String? ?? '',
      attachmentName: json['attachmentName'] as String?,
      attachmentUrl: json['attachmentUrl'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class AssignmentItem {
  final String id;
  final String title;
  final String? description;
  final String? subjectName;
  final String? dueAt;
  final bool submitted;
  final int submissionCount;
  final int totalStudents;
  final String? attachmentUrl;
  final String? attachmentName;

  const AssignmentItem({
    required this.id,
    required this.title,
    this.description,
    this.subjectName,
    this.dueAt,
    this.submitted = false,
    this.submissionCount = 0,
    this.totalStudents = 0,
    this.attachmentUrl,
    this.attachmentName,
  });

  factory AssignmentItem.fromJson(Map<String, dynamic> json) {
    final subject = json['subject'] as Map<String, dynamic>?;
    final mySubmission = json['mySubmission'];
    return AssignmentItem(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? 'Assignment',
      description: json['description'] as String?,
      subjectName: (json['subjectName'] as String?) ??
          (subject?['name'] as String?),
      dueAt: json['dueAt'] as String?,
      submitted: (json['submitted'] as bool?) ?? (mySubmission != null),
      submissionCount: (json['submissionCount'] as num?)?.toInt() ?? 0,
      totalStudents: (json['totalStudents'] as num?)?.toInt() ?? 0,
      attachmentUrl: json['attachmentUrl'] as String?,
      attachmentName: json['attachmentName'] as String?,
    );
  }
}

class HealthStatus {
  final bool ok;
  final String? database;
  final String? aiService;
  final int latencyMs;
  final String? message;

  const HealthStatus({
    required this.ok,
    this.database,
    this.aiService,
    required this.latencyMs,
    this.message,
  });
}
