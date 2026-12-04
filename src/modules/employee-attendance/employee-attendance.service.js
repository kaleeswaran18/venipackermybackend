
const mongoose = require("mongoose");
const EmployeeAttendance = require("./employee-attendance.model");
const Employee = require("../employee/employee.model");
const Location = require("../locations/location.model");
const FinanceCategory = require("../finance-category/finance-category.model");

const FinanceTransaction = require(
  "../finance-transaction/finance-transaction.model"
);

const {
  createTransaction,
  updateTransaction,
} = require("../finance-transaction/finance-transaction.service");

const {
  processEmployeeWeeklySalary,
} = require("../weekly-salary/weekly-salary.service");

// =========================
// GET WEEK START / END
// Sunday → Saturday
// =========================




const getWeekRange = (date) => {
  const currentDate = new Date(date);

  if (isNaN(currentDate.getTime())) {
    throw new Error("Invalid attendance date");
  }

  // Get date in YYYY-MM-DD format
  const year = currentDate.getUTCFullYear();
  const month = currentDate.getUTCMonth();
  const day = currentDate.getUTCDate();

  // Get Sunday (week start)
  const dayOfWeek = currentDate.getUTCDay();

  const sunday = new Date(
    Date.UTC(year, month, day - dayOfWeek)
  );

  // Get Saturday (week end)
  const saturday = new Date(
    Date.UTC(year, month, day - dayOfWeek + 6)
  );

  const formatDate = (date) => {
    return date.toISOString().split("T")[0];
  };

  return {
    weekStartDate: formatDate(sunday),
    weekEndDate: formatDate(saturday),
  };
};




// =========================
// CHECK WHETHER DATE IS WEEK END
// Sunday → Saturday
// =========================

const isWeekEndDate = (date, weekEndDate) => {
  const attendanceDate = new Date(date);
  const endDate = new Date(weekEndDate);

  return (
    attendanceDate.getFullYear() ===
      endDate.getFullYear() &&
    attendanceDate.getMonth() ===
      endDate.getMonth() &&
    attendanceDate.getDate() ===
      endDate.getDate()
  );
};

// =========================
// CREATE / ADD ATTENDANCE
// =========================





const createEmployeeAttendance = async (data, userId) => {
  const session = await mongoose.startSession();
  let result;

  console.log("\n========== ATTENDANCE API START ==========");
  console.log("User ID:", userId);
  console.log("Request Date:", data?.date);
  console.log("Locations Count:", data?.locations?.length);

  try {
    await session.withTransaction(async () => {

      console.log("\n[1] TRANSACTION STARTED");

      const {
        date,
        locations,
      } = data;

      if (!date) {
        throw new Error("Attendance date is required");
      }

      if (!locations || !Array.isArray(locations)) {
        throw new Error("Locations are required");
      }

      const {
        weekStartDate,
        weekEndDate,
      } = getWeekRange(date);

      console.log("[2] WEEK RANGE");
      console.log("Week Start:", weekStartDate);
      console.log("Week End:", weekEndDate);

      // Find existing weekly attendance using unique weekStartDate
      let attendance =
        await EmployeeAttendance.findOne({
          weekStartDate,
        }).session(session);

      console.log("[3] WEEKLY ATTENDANCE SEARCH");
      console.log("Attendance Found:", !!attendance);
      console.log("Attendance ID:", attendance?._id);

      // If weekly document doesn't exist, create it
      if (!attendance) {

        console.log("[4] CREATING NEW WEEKLY DOCUMENT");

        attendance =
          (await EmployeeAttendance.create(
            [{
              weekStartDate,
              weekEndDate,
              locations: [],
            }],
            { session }
          ))[0];

        console.log("New Attendance ID:", attendance._id);
      }

      const salaryProcessingEmployees = [];

      // =========================
      // PROCESS LOCATIONS
      // =========================

      for (const locationData of locations) {

        const {
          locationId,
          employees,
        } = locationData;

        console.log("\n[5] PROCESSING LOCATION");
        console.log("Location ID:", locationId);
        console.log("Employees Count:", employees?.length);

        const location =
          await Location.findById(locationId).session(session);

        console.log("Location Found:", !!location);

        if (!location) {
          throw new Error("Location not found");
        }

        if (
          !employees ||
          !Array.isArray(employees)
        ) {
          console.log("Employees array missing. Skipping location.");
          continue;
        }

        let locationEntry =
          attendance.locations.find(
            (item) =>
              item.locationId.toString() ===
              locationId.toString()
          );

        console.log(
          "Location Entry Found:",
          !!locationEntry
        );

        if (!locationEntry) {

          console.log("Creating Location Entry");

          attendance.locations.push({
            locationId,
            employees: [],
          });

          locationEntry =
            attendance.locations[
              attendance.locations.length - 1
            ];
        }

        // =========================
        // PROCESS EMPLOYEES
        // =========================

        for (const employeeData of employees) {

          const {
            employeeId,
            name,
            day,
          } = employeeData;

          console.log("\n[6] PROCESSING EMPLOYEE");
          console.log("Employee ID:", employeeId);
          console.log("Employee Name:", name);
          console.log("Day Data:", JSON.stringify(day));

          const employee =
            await Employee.findById(employeeId).session(session);

          console.log("Employee Found:", !!employee);

          if (!employee) {
            throw new Error(
              `Employee not found: ${employeeId}`
            );
          }

          let employeeEntry =
            locationEntry.employees.find(
              (item) =>
                item.employeeId.toString() ===
                employeeId.toString()
            );

          console.log(
            "Employee Entry Found:",
            !!employeeEntry
          );

          if (!employeeEntry) {

            console.log("Creating Employee Entry");

            locationEntry.employees.push({
              employeeId,
              name: name || employee.name,
              days: [],
            });

            employeeEntry =
              locationEntry.employees[
                locationEntry.employees.length - 1
              ];
          }

          // =========================
          // CHECK DUPLICATE DAY
          // =========================

          console.log("\n[7] CHECKING EXISTING DAY");

          const existingDay =
            employeeEntry.days.find(
              (item) => item.date === day.date
            );

          console.log("Existing Day Found:", !!existingDay);

          // =========================
          // DAILY DATE HISTORY
          // CAPTURE OLD DATA
          // =========================

          const historyFields = [
            "status",
            "workCategory",
            "permanentLocationId",
            "workLocationId",
            "temporaryRelocation",
            "toLocationId",
            "punchIn",
            "punchOut",
            "workingHours",
            "otApplicable",
            "otHours",
            "advance",
            "remark",
          ];

          const oldAttendanceData = {};

          historyFields.forEach((field) => {
            oldAttendanceData[field] = existingDay
              ? JSON.parse(
                  JSON.stringify(existingDay[field] ?? null)
                )
              : null;
          });

          if (existingDay) {
            console.log(
              "Existing Day Before Update:",
              existingDay.toObject
                ? existingDay.toObject()
                : existingDay
            );
          }

          let createdDay;

          if (existingDay) {

            console.log("\n[8] UPDATING EXISTING ATTENDANCE");

            if (day.status !== undefined)
              existingDay.status = day.status;

            if (day.punchIn !== undefined)
              existingDay.punchIn = day.punchIn;

            if (day.punchOut !== undefined)
              existingDay.punchOut = day.punchOut;

            if (day.workingHours !== undefined)
              existingDay.workingHours = day.workingHours;

            if (day.advance?.amount !== undefined)
              existingDay.advance.amount = day.advance.amount;

            if (day.advance?.remark !== undefined)
              existingDay.advance.remark = day.advance.remark;

            if (day.remark !== undefined)
              existingDay.remark = day.remark;

            createdDay = existingDay;

            console.log(
              "Updated Attendance Data:",
              createdDay.toObject
                ? createdDay.toObject()
                : createdDay
            );

          } else {

            console.log("\n[8] CREATING NEW DAILY ATTENDANCE");

            employeeEntry.days.push({
              date: day.date,

              status: day.status,

              workCategory:
                day.workCategory || null,

              permanentLocationId:
                day.permanentLocationId ||
                employee.permanentLocationId,

              workLocationId:
                day.workLocationId ||
                locationId,

              temporaryRelocation:
                day.temporaryRelocation || false,

              toLocationId:
                day.toLocationId || null,

              punchIn:
                day.punchIn || null,

              punchOut:
                day.punchOut || null,

              workingHours:
                day.workingHours || 0,

              otApplicable:
                day.otApplicable || false,

              otHours:
                day.otHours || 0,

              advance: {
                amount:
                  day.advance?.amount || 0,

                remark:
                  day.advance?.remark || null,
              },

              remark:
                day.remark || null,
            });

            createdDay =
              employeeEntry.days[
                employeeEntry.days.length - 1
              ];

            console.log(
              "Created Attendance Data:",
              createdDay.toObject
                ? createdDay.toObject()
                : createdDay
            );
          }

          // =========================
          // WEEKLY SALARY
          // =========================

          console.log("\n[9] CHECKING WEEKLY SALARY CONDITION");

          const isSaturday =
            isWeekEndDate(
              createdDay.date,
              attendance.weekEndDate
            );

          console.log("Is Week End:", isSaturday);
          console.log("Status:", createdDay.status);
          console.log("Punch Out:", createdDay.punchOut);

          if (
            isSaturday &&
            (
              createdDay.status === "Leave" ||
              (
                createdDay.status !== "Leave" &&
                Boolean(createdDay.punchOut)
              )
            )
          ) {

            console.log("Adding Employee to Salary Queue");

            salaryProcessingEmployees.push({
              employeeId: employee._id,
              weekStartDate: attendance.weekStartDate,
              weekEndDate: attendance.weekEndDate,
            });
          }

          // =========================
          // FINANCE TRANSACTION
          // =========================

          console.log("\n[10] CHECKING ADVANCE");

          console.log(
            "Advance Amount:",
            createdDay.advance?.amount
          );

          if (Number(createdDay.advance.amount) > 0) {

            console.log("Creating Finance Transaction");

            const advanceCategory = await FinanceCategory.findOne({
              name: "employeeadvancesalary",
              type: "expense",
            }).session(session);

            console.log(
              "Advance Category Found:",
              !!advanceCategory
            );

            if (!advanceCategory) {
              throw new Error(
                "Employee advance salary expense category not found"
              );
            }

            const transaction = await createTransaction(
              {
                entryMode: "automatic",
                type: "expense",
                categoryId: advanceCategory._id,
                locationId: createdDay.workLocationId,
                amount: Number(createdDay.advance.amount),
                transactionDate: new Date(),
                paymentMethod: "cash",
                description: `Employee Advance - ${employee.name}`,
                sourceModule: "employeeadvancesalary",
                sourceId: createdDay.advance.sourceId,
                sourceType: "daily-advance",
              },
              userId,
              {
                sourceModule: "employeeadvancesalary",
                session,
              }
            );

            createdDay.advance.transactionId = transaction._id;

            console.log(
              "Finance Transaction Created:",
              transaction._id
            );

          } else {
            console.log("No Advance. Finance Skipped.");
          }

          // =========================
          // DAILY DATE HISTORY
          // SAVE CREATE / UPDATE
          // =========================

          const changes = [];

          historyFields.forEach((field) => {

            const oldValue = oldAttendanceData[field];

            const newValue = JSON.parse(
              JSON.stringify(createdDay[field] ?? null)
            );

            if (
              JSON.stringify(oldValue) !==
              JSON.stringify(newValue)
            ) {
              changes.push({
                field,
                oldValue,
                newValue,
              });
            }
          });

          if (changes.length > 0) {

            attendance.dailyDateHistory.push({
              locationId,
              employeeId,

              // Actual Attendance Date
              attendanceDate: createdDay.date,

              // CREATE or UPDATE
              action: existingDay ? "UPDATE" : "CREATE",

              changedBy: userId,

              // Actual creation / update date and time
              changedAt: new Date(),

              changes,
            });

            console.log(
              "Daily Date History Saved:",
              existingDay ? "UPDATE" : "CREATE"
            );
          }
        }
      }

      // =========================
      // SAVE ATTENDANCE
      // =========================

      console.log("\n[11] SAVING ATTENDANCE");

      console.log(
        "Before Save - Attendance ID:",
        attendance._id
      );

      console.log(
        "Before Save - Modified Paths:",
        attendance.modifiedPaths()
      );

      await attendance.save({ session });

      console.log("[12] ATTENDANCE SAVE SUCCESS");

      // Verify saved document inside transaction
      const savedAttendance =
        await EmployeeAttendance.findById(
          attendance._id
        ).session(session);

      console.log(
        "[13] DATABASE VERIFICATION:",
        savedAttendance
          ? "DOCUMENT FOUND"
          : "DOCUMENT NOT FOUND"
      );

      if (savedAttendance) {
        console.log(
          "Saved Attendance:",
          JSON.stringify(
            savedAttendance.toObject(),
            null,
            2
          )
        );
      }

      // =========================
      // PROCESS WEEKLY SALARY
      // =========================

      console.log("\n[14] PROCESSING WEEKLY SALARY");

      console.log(
        "Salary Queue Count:",
        salaryProcessingEmployees.length
      );

      for (const salaryData of salaryProcessingEmployees) {

        console.log(
          "Processing Salary:",
          salaryData.employeeId
        );

        await processEmployeeWeeklySalary({
          ...salaryData,
          session
        });
      }

      result = attendance;

      console.log("\n[15] TRANSACTION CALLBACK COMPLETED");
    });

    console.log("\n[16] TRANSACTION COMMITTED SUCCESSFULLY");

    return result;

  } catch (error) {

    console.error("\n========== ATTENDANCE ERROR ==========");
    console.error("Error Message:", error.message);
    console.error("Error Stack:", error.stack);

    throw error;

  } finally {

    console.log("\n========== ATTENDANCE API END ==========");

    await session.endSession();
  }
};




// =========================
// GET ALL ATTENDANCE
// =========================

const getAllEmployeeAttendance = async () => {
  const attendance =
    await EmployeeAttendance.find()
      .populate(
        "locations.locationId",
        "_id name"
      )
      .populate(
        "locations.employees.employeeId",
        "_id employeeCode name phone"
      )
      .populate(
        "locations.employees.days.permanentLocationId",
        "_id name"
      )
      .populate(
        "locations.employees.days.workLocationId",
        "_id name"
      )
      .populate(
        "locations.employees.days.toLocationId",
        "_id name"
      )
      .sort({
        weekStartDate: -1,
      });

  return attendance;
};

// =========================
// GET ATTENDANCE BY ID
// =========================

const getEmployeeAttendanceById = async (
  attendanceId
) => {
  const attendance =
    await EmployeeAttendance.findById(
      attendanceId
    )
      .populate(
        "locations.locationId",
        "_id name"
      )
      .populate(
        "locations.employees.employeeId",
        "_id employeeCode name phone"
      )
      .populate(
        "locations.employees.days.permanentLocationId",
        "_id name"
      )
      .populate(
        "locations.employees.days.workLocationId",
        "_id name"
      )
      .populate(
        "locations.employees.days.toLocationId",
        "_id name"
      );

  if (!attendance) {
    throw new Error(
      "Employee attendance not found"
    );
  }

  return attendance;
};

// =========================
// UPDATE ATTENDANCE
// =========================



const updateEmployeeAttendance = async (
  attendanceId,
  data,
  userId
) => {
  const session = await mongoose.startSession();
  let result;

  try {
    await session.withTransaction(async () => {

      const attendance = await EmployeeAttendance.findById(
        attendanceId
      ).session(session);

      if (!attendance) {
        throw new Error("Employee attendance not found");
      }

      const {
        locationId,
        employeeId,
        date,
        day,
      } = data;

      const locationEntry = attendance.locations.find(
        (item) =>
          item.locationId.toString() === locationId.toString()
      );

      if (!locationEntry) {
        throw new Error("Location attendance not found");
      }

      const employeeEntry = locationEntry.employees.find(
        (item) =>
          item.employeeId.toString() === employeeId.toString()
      );

      if (!employeeEntry) {
        throw new Error("Employee attendance not found");
      }

      const dailyAttendance = employeeEntry.days.find(
        (item) =>
          new Date(item.date).toDateString() ===
          new Date(date).toDateString()
      );

      if (!dailyAttendance) {
        throw new Error("Daily attendance not found");
      }

      // =========================
      // DAILY DATE HISTORY
      // CAPTURE OLD DATA
      // =========================

      const historyFields = [
        "status",
        "workCategory",
        "workLocationId",
        "temporaryRelocation",
        "toLocationId",
        "punchIn",
        "punchOut",
        "workingHours",
        "otApplicable",
        "otHours",
        "advance",
        "remark",
      ];

      const oldAttendanceData = {};

      historyFields.forEach((field) => {
        oldAttendanceData[field] = JSON.parse(
          JSON.stringify(dailyAttendance[field] ?? null)
        );
      });

      // =========================
      // UPDATE DAILY DATA
      // =========================

      if (day.status !== undefined) {
        dailyAttendance.status = day.status;
      }

      if (day.workCategory !== undefined) {
        dailyAttendance.workCategory = day.workCategory;
      }

      if (day.workLocationId !== undefined) {
        const location = await Location.findById(
          day.workLocationId
        ).session(session);

        if (!location) {
          throw new Error("Work location not found");
        }

        dailyAttendance.workLocationId = day.workLocationId;
      }

      if (day.temporaryRelocation !== undefined) {
        dailyAttendance.temporaryRelocation =
          day.temporaryRelocation;

        if (day.temporaryRelocation && day.toLocationId) {
          const location = await Location.findById(
            day.toLocationId
          ).session(session);

          if (!location) {
            throw new Error(
              "Temporary relocation location not found"
            );
          }

          dailyAttendance.toLocationId = day.toLocationId;
        }

        if (!day.temporaryRelocation) {
          dailyAttendance.toLocationId = null;
        }
      }

      if (day.punchIn !== undefined) {
        dailyAttendance.punchIn = day.punchIn;
      }

      if (day.punchOut !== undefined) {
        dailyAttendance.punchOut = day.punchOut;
      }

      if (day.workingHours !== undefined) {
        dailyAttendance.workingHours = day.workingHours;
      }

      if (day.otApplicable !== undefined) {
        dailyAttendance.otApplicable = day.otApplicable;
      }

      if (day.otHours !== undefined) {
        dailyAttendance.otHours = day.otHours;
      }

      // =========================
      // ADVANCE UPDATE
      // =========================

      if (day.advance !== undefined) {

        const oldAdvanceAmount = Number(
          dailyAttendance.advance?.amount || 0
        );

        const newAdvanceAmount =
          day.advance.amount !== undefined
            ? Number(day.advance.amount || 0)
            : oldAdvanceAmount;

        if (!Number.isFinite(newAdvanceAmount) || newAdvanceAmount < 0) {
          throw new Error("Invalid employee advance amount");
        }

        const advanceCategory = await FinanceCategory.findOne({
          name: "employeeadvancesalary",
          type: "expense",
        }).session(session);

        if (!advanceCategory && newAdvanceAmount > 0) {
          throw new Error(
            "Employee advance salary expense category not found"
          );
        }

        // =========================
        // 0 -> Greater than 0
        // CREATE TRANSACTION
        // =========================

        if (oldAdvanceAmount <= 0 && newAdvanceAmount > 0) {

          const transaction = await createTransaction(
            {
              entryMode: "automatic",
              type: "expense",
              categoryId: advanceCategory._id,
              locationId: dailyAttendance.workLocationId,
              amount: newAdvanceAmount,
              transactionDate: new Date(),
              paymentMethod: "cash",
              description: `Employee Advance - ${employeeEntry.name}`,
              sourceModule: "employeeadvancesalary",
              sourceId: dailyAttendance.advance?.sourceId,
              sourceType: "daily-advance",
            },
            userId,
            {
              sourceModule: "employeeadvancesalary",
              session,
            }
          );

          dailyAttendance.advance.transactionId =
            transaction._id;
        }

        // =========================
        // Greater than 0 -> Greater than 0
        // UPDATE EXISTING TRANSACTION
        // =========================

        if (oldAdvanceAmount > 0 && newAdvanceAmount > 0) {

          let existingTransaction = null;

          // First priority: transactionId

          if (dailyAttendance.advance?.transactionId) {
            existingTransaction = await FinanceTransaction.findOne({
              _id: dailyAttendance.advance.transactionId,
              sourceModule: "employeeadvancesalary",
              isDeleted: false,
            }).session(session);
          }

          // Fallback: sourceId

          const advanceSourceId =
            dailyAttendance.advance?.sourceId;

          if (!existingTransaction && advanceSourceId) {
            existingTransaction = await FinanceTransaction.findOne({
              sourceModule: "employeeadvancesalary",
              sourceId: advanceSourceId,
              sourcePaymentId: null,
              sourceType: "daily-advance",
              isDeleted: false,
            }).session(session);
          }

          if (!existingTransaction) {
            throw new Error(
              "Existing employee advance finance transaction not found"
            );
          }

          const updatedTransaction = await updateTransaction(
            {
              sourceId: existingTransaction.sourceId,
              sourcePaymentId:
                existingTransaction.sourcePaymentId || null,
              sourceType: existingTransaction.sourceType,
            },
            {
              type: "expense",
              categoryId: advanceCategory._id,
              locationId: dailyAttendance.workLocationId,
              amount: newAdvanceAmount,
              transactionDate: new Date(),
              paymentMethod: "cash",
              description: `Employee Advance - ${employeeEntry.name}`,
            },
            userId,
            {
              sourceModule: "employeeadvancesalary",
              session,
            }
          );

          dailyAttendance.advance.transactionId =
            updatedTransaction?._id || existingTransaction._id;
        }

        // =========================
        // UPDATE ATTENDANCE ADVANCE
        // =========================

        dailyAttendance.advance.amount = newAdvanceAmount;

        if (day.advance.remark !== undefined) {
          dailyAttendance.advance.remark =
            day.advance.remark || null;
        }
      }

      // Remark

      if (day.remark !== undefined) {
        dailyAttendance.remark = day.remark;
      }

      // =========================
      // DAILY DATE HISTORY
      // CAPTURE NEW DATA
      // =========================

      const changes = [];

      historyFields.forEach((field) => {

        const oldValue = oldAttendanceData[field];

        const newValue = JSON.parse(
          JSON.stringify(dailyAttendance[field] ?? null)
        );

        if (
          JSON.stringify(oldValue) !==
          JSON.stringify(newValue)
        ) {
          changes.push({
            field,
            oldValue,
            newValue,
          });
        }
      });

      // Add history only when actual data changed

      if (changes.length > 0) {
        attendance.dailyDateHistory.push({
          locationId,
          employeeId,
          attendanceDate: dailyAttendance.date,
          action: "UPDATE",
          changedBy: userId,
          changedAt: new Date(),
          changes,
        });
      }

      // =========================
      // SAVE ATTENDANCE
      // =========================

      await attendance.save({ session });

      // =========================
      // WEEKLY SALARY TRIGGER
      // =========================

      if (
        isWeekEndDate(
          dailyAttendance.date,
          attendance.weekEndDate
        ) &&
        (
          dailyAttendance.status === "Leave" ||
          (
            dailyAttendance.status !== "Leave" &&
            Boolean(dailyAttendance.punchOut)
          )
        )
      ) {
        await processEmployeeWeeklySalary({
          employeeId,
          weekStartDate: attendance.weekStartDate,
          weekEndDate: attendance.weekEndDate,
          session,
        });
      }

      result = attendance;
    });

    return result;

  } finally {
    await session.endSession();
  }
};


// =========================
// DELETE WEEKLY ATTENDANCE
// =========================

const deleteEmployeeAttendance = async (
  attendanceId
) => {
  const attendance =
    await EmployeeAttendance.findById(
      attendanceId
    );

  if (!attendance) {
    throw new Error(
      "Employee attendance not found"
    );
  }

  await EmployeeAttendance.findByIdAndDelete(
    attendanceId
  );

  return {
    id: attendance._id,
    message:
      "Employee weekly attendance deleted successfully",
  };
};

// ========================================
// GET TODAY LOCATION-WISE ATTENDANCE SUMMARY
// ========================================

const getTodayLocationAttendanceSummary = async (dateInput) => {
  // --------------------------------
  // STEP 1: Date normalize
  // date anuppalana inniku date (local YYYY-MM-DD)
  // --------------------------------

  const date = dateInput || new Date().toLocaleDateString("en-CA");

  const [y, m, d] = date.split("-").map(Number);
  const targetDate = new Date(y, m - 1, d);

  if (isNaN(targetDate.getTime())) {
    const error = new Error("Invalid date");
    error.statusCode = 400;
    throw error;
  }

  const targetDateString = targetDate.toDateString();

  const {
    weekStartDate,
    weekEndDate,
  } = getWeekRange(date);

  // Get all locations dynamically
  const locations = await Location.find()
    .select("_id name")
    .lean();

  // Initialize every location with zero count
  const locationMap = new Map();

  locations.forEach((location) => {
    locationMap.set(location._id.toString(), {
      locationId: location._id,
      locationName: location.name,
      attendanceCount: 0,
      employeeIds: new Set(),
    });
  });

  // Find selected date's week attendance document
  const attendance = await EmployeeAttendance.findOne({
    weekStartDate,
    weekEndDate,
  }).lean();

  if (!attendance) {
    return {
      date,
      locations: Array.from(locationMap.values()).map(
        ({ employeeIds, ...location }) => location
      ),
    };
  }

  // Scan all employee attendance records
  for (const locationEntry of attendance.locations || []) {
    for (const employeeEntry of locationEntry.employees || []) {
      // Selected date record
      const todayRecord = (employeeEntry.days || []).find(
        (day) => new Date(day.date).toDateString() === targetDateString
      );

      if (!todayRecord) continue;

      // Count only employees who are present/working
      const presentStatuses = [
        "Working",
        "Half Day",
        "Permission",
      ];

      if (!presentStatuses.includes(todayRecord.status)) {
        continue;
      }

      // Actual working location — not permanent location
      const workLocationId =
        todayRecord.workLocationId?.toString();

      if (!workLocationId) continue;

      const targetLocation = locationMap.get(workLocationId);

      if (!targetLocation) continue;

      // Prevent duplicate employee counting
      const employeeId =
        employeeEntry.employeeId.toString();

      targetLocation.employeeIds.add(employeeId);
    }
  }

  // Convert Set size into attendance count
  const result = Array.from(locationMap.values()).map(
    ({ employeeIds, ...location }) => ({
      ...location,
      attendanceCount: employeeIds.size,
    })
  );

  return {
    date,
    locations: result,
  };
};


module.exports = {
  createEmployeeAttendance,
  getAllEmployeeAttendance,
  getEmployeeAttendanceById,
  updateEmployeeAttendance,
  deleteEmployeeAttendance,
  getTodayLocationAttendanceSummary,
};
